import assert from "node:assert/strict";
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { button, painted, production, saved } from "./production.mjs";

const wide = { width: 1120, height: 775 };
const narrow = { width: 320, height: 700 };
const canvas = (tab) => tab.getByRole("application");
const chooser = (tab) => tab.getByRole("combobox", { name: "Background revision" });
const mid = (b) => ({ x: (b.left + b.right) / 2, y: (b.top + b.bottom) / 2 });
const close = (actual, expected, tolerance = 1) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, actual + " should be near " + expected);

async function chooseFile(tab, path, append = false) {
  await button(tab, /^Pages, /).click();
  await button(tab, append ? "Import background revision" : "Import document").click();
  await tab.getByLabel("Document file").setInputFiles(path);
  await tab.getByRole("region", { name: "Document preview" }).waitFor();
  assert.ok(
    (await tab.locator("dialog canvas").getAttribute("aria-label")).includes("highest value"),
  );
  await button(tab, append ? "Add revision" : "Create page").click();
  await saved(tab);
}

async function openPage(tab, title) {
  await button(tab, /^Pages, /).click();
  await tab.getByRole("searchbox").fill(title);
  await tab.getByRole("list", { name: "Recent pages" }).getByText(title, { exact: true }).click();
  await button(tab, "Pages, " + title).waitFor();
  await saved(tab);
}

// Drive the real navigation controls. Use a known camera independently of
// the saved preference so projection and persistence cannot mask each other.
async function camera(tab, x, y, zoom = 1) {
  if (await button(tab, "Pan").count()) await button(tab, "Pan").click();
  await button(tab, "Reset view").click();
  await canvas(tab).focus();
  for (const [amount, positive, negative] of [
    [x, "Right", "Left"],
    [y, "Down", "Up"],
  ]) {
    for (let n = 0; n < Math.abs(amount) / 64; n++)
      await tab.keyboard.press("Arrow" + (amount > 0 ? positive : negative));
  }
  for (const level of [1.25, 1.5, 1.75, 2, 2.5, 3, 4, 6, 8]) {
    if (level > zoom) break;
    await button(tab, "Zoom in").click();
  }
  await tab.getByText(zoom * 100 + "%", { exact: true }).waitFor();
  const rect = await canvas(tab).boundingBox();
  assert.ok(rect);
  return { x, y, zoom, rect };
}

function point({ x, y, zoom, rect }, px, py) {
  return [rect.x + rect.width / 2 + (px - x) * zoom, rect.y + rect.height / 2 + (py - y) * zoom];
}

function beside(tab, edition, zoom = 1) {
  return camera(tab, -384, Math.round(mid(edition.phrase).y / 64) * 64, zoom);
}

async function pixels(tab, view, bounds) {
  const [[x, y], [end, bottom]] = [
    point(view, bounds.left, bounds.top),
    point(view, bounds.right, bounds.bottom),
  ];
  // Use pixels fully inside the region. In the Markdown lesson the image
  // and the next line share a fractional edge at exactly the same Y.
  const left = Math.max(0, Math.ceil(x - view.rect.x)),
    top = Math.max(0, Math.ceil(y - view.rect.y));
  const width = Math.min(Math.floor(end - view.rect.x), view.rect.width) - left;
  const height = Math.min(Math.floor(bottom - view.rect.y), view.rect.height) - top;
  assert.ok(width > 0 && height > 0);
  // Only the worksheet canvas is sampled. No SVG or editable text can
  // contribute pixels and accidentally satisfy the diagram or word check.
  const handle = await tab.waitForFunction(
    ({ left, top, width, height }) => {
      const source = document.querySelector('[role="application"] > canvas');
      const sample = document.createElement("canvas");
      sample.width = width;
      sample.height = height;
      const ctx = sample.getContext("2d");
      ctx.drawImage(source, -left, -top);
      const data = ctx.getImageData(0, 0, width, height).data;
      let dark = 0;
      for (let n = 0; n < data.length; n += 4) if (data[n + 3] > 100 && data[n] < 180) dark++;
      return dark > 30 ? sample.toDataURL() : null;
    },
    { left, top, width, height },
  );
  const value = await handle.jsonValue();
  await handle.dispose();
  return value;
}

async function checkCircle(tab, edition, view) {
  const b = await tab.locator("path[data-stroke-id]").first().boundingBox();
  const { phrase } = edition;
  const [left, top] = point(view, phrase.left, phrase.top);
  const [right, bottom] = point(view, phrase.right, phrase.bottom);
  assert.ok(
    b && b.x < left && b.y < top && b.x + b.width > right && b.y + b.height > bottom,
    "Circle must surround both words",
  );
  close(b.x + b.width / 2, (left + right) / 2, view.zoom * 2);
  close(b.y + b.height / 2, (top + bottom) / 2, view.zoom * 2);
  return pixels(tab, view, phrase);
}

async function checkMargin(tab, edition, view, text) {
  const label = tab.locator("[data-text-id]");
  await label.waitFor();
  assert.equal(await label.textContent(), text);
  const b = await label.boundingBox();
  const [x, y] = point(view, -704, edition.phrase.top);
  close(b.x, x, 2 * view.zoom);
  close(b.y, y, 2 * view.zoom);
  assert.ok(
    b.x + b.width < point(view, edition.bounds.left, 0)[0],
    "Label must remain in the margin",
  );
}

async function draw(tab, view, points) {
  await button(tab, "Pen").click();
  await tab.mouse.move(...point(view, ...points[0]));
  await tab.mouse.down();
  for (const position of points.slice(1)) await tab.mouse.move(...point(view, ...position));
  await tab.mouse.up();
  await saved(tab);
}

async function annotate(app, tab, path, title, text) {
  await chooseFile(tab, path);
  const initial = await app.worksheet(title);
  const [edition] = initial.editions;
  assert.equal(await chooser(tab).inputValue(), edition.id);
  assert.equal(initial.entry.current, 1);
  assert.equal(edition.images.length, 1);
  assert.ok(edition.phrase.top >= edition.chart.bottom);
  const view = await beside(tab, edition);
  const chart = await pixels(tab, view, edition.chart);
  const phrase = await pixels(tab, view, edition.phrase);
  const centre = mid(edition.phrase);
  const rx = (edition.phrase.right - edition.phrase.left) / 2 + 10;
  const ry = (edition.phrase.bottom - edition.phrase.top) / 2 + 8;
  await draw(
    tab,
    view,
    Array.from({ length: 33 }, (_, index) => {
      const angle = (index * Math.PI) / 16;
      return [centre.x + rx * Math.cos(angle), centre.y + ry * Math.sin(angle)];
    }),
  );
  await button(tab, "Text").click();
  await tab.mouse.click(...point(view, -704, edition.phrase.top));
  await tab.getByRole("textbox", { name: "Edit text" }).waitFor();
  await tab.keyboard.insertText(text);
  await button(tab, "Done").click();
  await saved(tab);
  const result = await app.worksheet(title);
  const ids = result.items.map((i) => i.id);
  assert.equal(ids.length, 2);
  assert.ok(result.items.every((i) => !i.binding));
  assert.deepEqual(await painted(tab), ids);
  await checkMargin(tab, edition, view, text);
  assert.equal(await checkCircle(tab, edition, view), phrase);
  await button(tab, "Hide Layer 1").click();
  await saved(tab);
  assert.deepEqual(await painted(tab), []);
  assert.equal(await pixels(tab, view, edition.phrase), phrase);
  assert.equal(await pixels(tab, view, edition.chart), chart);
  await button(tab, "Show Layer 1").click();
  await saved(tab);
  const zoomed = await beside(tab, edition, 1.25);
  await checkCircle(tab, edition, zoomed);
  await checkMargin(tab, edition, zoomed, text);
  const high = await camera(tab, -256, view.y, 8);
  await checkCircle(tab, edition, high);
  await tab.setViewportSize(narrow);
  const phone = await camera(tab, -256, view.y);
  assert.ok(phone.rect.height > 200);
  await checkCircle(tab, edition, phone);
  await checkMargin(tab, edition, await camera(tab, -640, view.y), text);
  await tab.setViewportSize(wide);
  return { title, text, ids, edition, chart, phrase };
}

async function verify(tab, data) {
  const { text, edition, chart, phrase, ids } = data;
  const view = await beside(tab, edition);
  assert.deepEqual((await painted(tab)).slice(0, 2), ids);
  assert.equal(await pixels(tab, view, edition.chart), chart);
  assert.equal(await checkCircle(tab, edition, view), phrase);
  await checkMargin(tab, edition, view, text);
}

async function attachAnswers(app, tab, sheet) {
  const { x, y } = mid(sheet.edition.cell);
  const view = await camera(tab, 0, 320);
  await button(tab, "Add layer").click();
  await saved(tab);
  for (const offset of [-22, 22]) {
    await draw(tab, view, [
      [x + offset - 6, y],
      [x + offset, y + 6],
      [x + offset + 8, y - 6],
    ]);
  }
  await button(tab, "Select").click();
  await tab.mouse.move(...point(view, x - 45, y - 20));
  await tab.mouse.down();
  await tab.mouse.move(...point(view, x + 45, y + 20));
  await tab.mouse.up();
  assert.equal(await tab.locator("[data-selected-id]").count(), 2);
  await button(tab, "Attach to anchor").click();
  await button(tab, "Attach to Q2").tap();
  await saved(tab);
  await button(tab, "Actions for Layer 2").click();
  await tab.getByRole("menuitem", { name: "Move down", exact: true }).click();
  await saved(tab);
  const after = await app.worksheet(sheet.title);
  const answers = after.items.filter((item) => item.binding);
  assert.deepEqual(after.items.slice(0, 2), answers);
  assert.equal(answers.length, 2);
  for (const item of answers) {
    assert.deepEqual(item.binding, { reference: sheet.edition.id, key: "Q2" });
  }
  return answers;
}

// Calculate expected positions from each stroke centre, independently of
// the editor placement code. Read the actual painted SVG in page units.
async function checkEditions(app, tab, sheet, answers) {
  const before = await app.worksheet(sheet.title);
  assert.equal(before.editions.length, 3);
  assert.deepEqual(
    before.items.filter((item) => item.binding),
    answers,
  );
  const [first, second, third] = before.editions;
  assert.deepEqual(first, sheet.edition);
  assert.ok(!third.cell);
  await camera(tab, 0, 256);
  for (const revision of [first, third, second, first]) {
    await chooser(tab).selectOption(revision.id);
    const from = first.cell,
      to = revision.cell ?? second.cell;
    for (const { id, bounds } of answers) {
      const p = mid(bounds);
      const box = await tab.locator('[data-stroke-id="' + id + '"]').evaluate((path) => {
        const { x, y, width, height } = path.getBBox();
        return { x, y, width, height };
      });
      close(
        box.x + box.width / 2,
        to.left + ((p.x - from.left) * (to.right - to.left)) / (from.right - from.left),
        0.01,
      );
      close(
        box.y + box.height / 2,
        to.top + ((p.y - from.top) * (to.bottom - to.top)) / (from.bottom - from.top),
        0.01,
      );
    }
    assert.equal(await button(tab, "2 unanchored notes").count(), revision === third ? 1 : 0);
  }
  await app.remembered(before.entry.id, first.id);
  const after = await app.worksheet(sheet.title);
  assert.deepEqual(after.entry, before.entry);
  assert.deepEqual(after.items, before.items);
  return after.editions;
}

async function passive(tab, app) {
  assert.equal(await tab.evaluate(() => localStorage.getItem("worksheet-canary")), "untouched");
  assert.equal(tab.url(), "https://notesense.test/");
  assert.equal(
    await tab.locator('iframe,object,form[action],a[href*="worksheet-canary"]').count(),
    0,
  );
  assert.deepEqual(app.blocked, []);
}

async function importUntrusted(tab, app, path) {
  await tab.evaluate(() => localStorage.setItem("worksheet-canary", "untouched"));
  await button(tab, /^Pages, /).click();
  await button(tab, "Import document").click();
  await tab.getByLabel("Document file").setInputFiles(path);
  const changes = tab.getByRole("region", { name: "Import warnings" });
  await changes.waitFor();
  const warnings = await changes.innerText();
  assert.match(warnings, /image|placeholder/i);
  assert.match(warnings, /script|active/i);
  assert.match(
    await tab.locator("dialog canvas").getAttribute("aria-label"),
    /Keep the link label/,
  );
  await passive(tab, app);
  await button(tab, "Create page").click();
  await saved(tab);
  await passive(tab, app);
  const original = await app.worksheet("Visible lesson");
  assert.equal(original.editions[0].images.length, 0);
  assert.ok(original.editions[0].chart);
  return original.editions;
}

async function checkReader(app, tab, sheet, answers) {
  const before = await app.worksheet(sheet.title);
  const [first, , last] = before.editions;
  const reader = await app.open();
  try {
    await button(reader, "Pages, Growth").waitFor();
    await button(reader, "Save details, Read-only").waitFor();
    await chooser(reader).selectOption(last.id);
    await button(reader, "2 unanchored notes").click();
    await button(reader, "Locate Q2, Layer 2 · Stroke 1").click();
    assert.equal(await button(reader, "Pen").count(), 0);
    assert.equal(await chooser(tab).inputValue(), first.id);
    assert.equal((await app.worksheet(sheet.title)).place.revisionId, first.id);
    await button(reader, "Edit a copy").click();
    const title = "Growth (copy)";
    await button(reader, "Pages, " + title).waitFor();
    await saved(reader);
    const copy = await app.worksheet(title);
    assert.notEqual(copy.entry.id, before.entry.id);
    assert.deepEqual(copy.editions, before.editions);
    assert.deepEqual(copy.items, before.items);
    await chooser(reader).selectOption(first.id);
    const view = await camera(reader, 0, 320);
    await button(reader, "Layer 2").click();
    await button(reader, "Eraser").click();
    const at = mid(answers[0].bounds);
    await reader.mouse.click(...point(view, at.x, at.y));
    await saved(reader);
    const erased = await app.worksheet(title);
    assert.deepEqual(
      erased.items,
      before.items.filter((item) => item.id !== answers[0].id),
    );
    assert.deepEqual(erased.editions, before.editions);
    const original = await app.worksheet(sheet.title);
    assert.deepEqual(original.entry, before.entry);
    assert.deepEqual(original.items, before.items);
    await verify(reader, sheet);
  } finally {
    await reader.close();
  }
}

async function checkRecovery(app, tab, lesson) {
  const before = await app.worksheet(lesson.title);
  const [edition] = before.editions;
  await app.damageDiagram([before.entry.id, edition.id, edition.images[0].id]);
  await tab.reload();
  await tab.getByText(/Read-only recovery/).waitFor();
  await tab.getByText(/Diagram unavailable in revision 1/).waitFor();
  assert.equal(await button(tab, "Edit a copy").count(), 0);
  assert.equal(await button(tab, "Pen").count(), 0);
  const view = await beside(tab, edition);
  assert.ok(
    (await checkCircle(tab, edition, view)) === lesson.phrase,
    "The phrase below a lost diagram moved",
  );
  await checkMargin(tab, edition, view, lesson.text);
  await button(tab, "Find document").click();
  const after = await app.worksheet(lesson.title);
  assert.equal(after.editions[0].images.length, 0);
  assert.deepEqual(after.editions[0].chart, edition.chart);
  assert.deepEqual(after.editions[0].phrase, edition.phrase);
  assert.deepEqual(after.entry, before.entry);
  assert.deepEqual(after.items, before.items);
  assert.ok(after.recovery);
}

async function visit(profile, run, seedWhite = false) {
  const context = await chromium.launchPersistentContext(profile, {
    viewport: wide,
    hasTouch: true,
    offline: true,
  });
  try {
    const app = await production(context);
    if (seedWhite) await app.seed("mixed");
    const tab = await app.open();
    const pages = context.pages().length;
    assert.equal(await tab.evaluate(() => navigator.onLine), false);
    const result = await run(app, tab, context);
    assert.equal(context.pages().length, pages);
    assert.deepEqual(app.blocked, []);
    assert.deepEqual(app.errors, []);
    return result;
  } finally {
    await context.close();
  }
}

export async function worksheetRelease() {
  const profile = await mkdtemp(join(tmpdir(), "notesense-documents-"));
  const files = await mkdtemp(join(tmpdir(), "notesense-inputs-"));
  try {
    const html = join(files, "worksheet.html"),
      md = join(files, "lesson.md");
    await copyFile("tests/fixtures/worksheet.html", html);
    await copyFile("tests/fixtures/lesson.md", md);
    const unmarked = join(files, "unmarked.md");
    const unsafe = join(files, "untrusted.html");
    await copyFile("tests/fixtures/untrusted.html", unsafe);
    await writeFile(unmarked, (await readFile(md, "utf8")).replace("{#Q2}\n", ""));
    const results = await visit(
      profile,
      async (app, tab) => {
        const white = await app.worksheet("Algebra");
        const sheet = await annotate(app, tab, html, "Growth", "Check the chart");
        const lesson = await annotate(app, tab, md, "Measuring growth", "Compare the units");
        const inert = await importUntrusted(tab, app, unsafe);
        await openPage(tab, sheet.title);
        await verify(tab, sheet);
        const answers = await attachAnswers(app, tab, sheet);
        await chooseFile(tab, md, true);
        await chooseFile(tab, unmarked, true);
        const editions = await checkEditions(app, tab, sheet, answers);
        return { sheet, lesson, answers, editions, white, inert };
      },
      true,
    );
    await rm(files, { recursive: true });
    console.log(
      "Annotated both local files at 125% and 800% and resized to 320 x 700. Closed Chromium and removed the input directory.",
    );
    await visit(profile, async (app, tab) => {
      await button(tab, "Pages, Growth").waitFor();
      assert.equal(await chooser(tab).inputValue(), results.sheet.edition.id);
      assert.deepEqual(
        await checkEditions(app, tab, results.sheet, results.answers),
        results.editions,
      );
      await verify(tab, results.sheet);
      await checkReader(app, tab, results.sheet, results.answers);
      await openPage(tab, results.lesson.title);
      await verify(tab, results.lesson);
      await checkRecovery(app, tab, results.lesson);
      await openPage(tab, "Visible lesson");
      await passive(tab, app);
      assert.deepEqual((await app.worksheet("Visible lesson")).editions, results.inert);
      await openPage(tab, "Algebra");
      assert.equal(await chooser(tab).count(), 0);
      assert.equal(await canvas(tab).locator("canvas").count(), 0);
      await button(tab, "Fit visible notes").click();
      await tab.getByText("X 40", { exact: true }).waitFor();
      await tab.getByText("Y 45", { exact: true }).waitFor();
      const white = await app.worksheet("Algebra");
      assert.deepEqual(white.items, results.white.items);
      assert.deepEqual(white.entry, results.white.entry);
      assert.deepEqual(white.editions, []);
      console.log(
        "Confirmed independent reader and copy, inert hostile HTML, protected notes after image damage, and unchanged white geometry and Fit.",
      );
    });
    console.log(
      "Offline restart preserved the exact phrase and diagram pixels, ink coordinates and independent margin labels in both documents.",
    );
  } finally {
    await rm(files, { recursive: true, force: true });
    await rm(profile, { recursive: true, force: true });
  }
}
