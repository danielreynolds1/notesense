import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright";
import { attachProbe } from "./editorProbe.mjs";
import { environment, percentiles, round } from "./harness.mjs";
import { button, painted, production, saved } from "./production.mjs";

const sections = 200;
const body = (await readFile("tests/fixtures/bearing-vibration.html", "utf8")).split("</title>")[1];
function file(edition) {
  const heading = "<title>Long vibration report</title><h1>Edition " + edition + "</h1>";
  const html =
    heading +
    Array.from({ length: sections }, (_, i) =>
      body.replaceAll(/data-id="([^"]+)"/g, `data-id="$1-${i}"`),
    ).join("");
  return { name: "long-" + edition + ".html", mimeType: "text/html", buffer: Buffer.from(html) };
}

function observe() {
  const payloads = { items: 0, backgrounds: 0, images: 0 };
  for (const method of ["add", "put"]) {
    const original = IDBObjectStore.prototype[method];
    IDBObjectStore.prototype[method] = function (...args) {
      if (Object.hasOwn(payloads, this.name)) payloads[this.name]++;
      return original.apply(this, args);
    };
  }
  Object.assign(window, { payloads });
}

async function importReport(tab, number) {
  await button(tab, /^Pages, /).click();
  await button(tab, number === 1 ? "Import document" : "Import background revision").click();
  const input = tab.getByLabel("Document file");
  await input.evaluate((field) => {
    field.addEventListener(
      "change",
      () => {
        const start = performance.now();
        let previous = start,
          gap = 0;
        const check = () => {
          const now = performance.now();
          gap = Math.max(gap, now - previous);
          previous = now;
          if (document.querySelector("dialog canvas"))
            window.preparation = { preview: now - start, maxFrameGap: gap };
          else requestAnimationFrame(check);
        };
        requestAnimationFrame(check);
      },
      { once: true },
    );
  });
  await input.setInputFiles(file(number));
  await tab.waitForFunction(() => window.preparation, undefined, { timeout: 32000 });
  const confirm = button(tab, number === 1 ? "Create page" : "Add revision");
  await confirm.evaluate((element) => {
    element.addEventListener(
      "click",
      () => {
        window.started = performance.now();
      },
      { once: true },
    );
  });
  await confirm.click();
  await saved(tab);
  const { preview, maxFrameGap, commit, writes } = await tab.evaluate(() => ({
    ...window.preparation,
    commit: performance.now() - window.started,
    writes: window.payloads,
  }));
  assert.deepEqual(writes, { items: 0, backgrounds: 1, images: sections });
  console.log(
    "Import " + number,
    JSON.stringify({
      preview: round(preview),
      maxFrameGap: round(maxFrameGap),
      commit: round(commit),
      writes,
    }),
  );
}

async function navigation() {
  const frame = () =>
    new Promise((resolve) => requestAnimationFrame(() => resolve(performance.now())));
  const select = document.querySelector('select[aria-label="Background revision"]');
  const revision = [],
    zoom = [];
  async function sample(action, rows) {
    await frame();
    const t = performance.now();
    action();
    rows.push((await frame()) - t);
  }
  for (let i = 0; i < 20; i++) {
    await sample(() => {
      select.selectedIndex = 1 - select.selectedIndex;
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }, revision);
    if (
      !document
        .querySelector("canvas")
        .getAttribute("aria-label")
        .includes("Edition " + (select.selectedIndex + 1))
    )
      throw new Error("The selected document was not painted");
    await sample(
      () =>
        document.querySelector('button[aria-label="Zoom ' + (i % 2 ? "out" : "in") + '"]').click(),
      zoom,
    );
  }
  return { revision, zoom };
}

const browser = await chromium.launch();
try {
  environment(browser);
  // The extra 45 pixels give the same 840 × 600 drawing surface as the
  // white-page storage benchmark.
  const context = await browser.newContext({
    viewport: { width: 1120, height: 820 },
    offline: true,
  });
  const app = await production(context);
  const first = await app.open();
  await first.evaluate(observe);
  await importReport(first, 1);
  const initial = await app.analysis("Long vibration report");
  const id = initial.entry.id;
  await app.remembered(id, initial.editions[0].id);
  await first.close();
  await app.seedNotes(id);
  const tab = await app.open();
  await saved(tab);
  await button(tab, "Reset view").click();
  const ids = await painted(tab);
  assert.equal(ids.length, 3025);
  const client = await context.newCDPSession(tab);
  const heap = {};
  async function memory(stage) {
    await client.send("HeapProfiler.collectGarbage");
    heap[stage] = round((await client.send("Runtime.getHeapUsage")).usedSize / 2 ** 20);
  }
  await memory("first");
  await tab.evaluate(observe);
  await importReport(tab, 2);
  const doc = await app.analysis("Long vibration report");
  assert.equal(doc.editions.length, 2);
  for (const edition of doc.editions) assert.equal(edition.regions, sections * 2);
  const [edition] = doc.editions;
  console.log(
    "Per edition",
    JSON.stringify({
      source: edition.bytes,
      height: round(edition.bounds.bottom),
      drawings: edition.drawings,
      images: edition.images.length,
      pngBytes: edition.images.reduce((sum, image) => sum + image.bytes, 0),
    }),
  );
  await memory("second");
  const nav = await tab.evaluate(navigation);
  console.log(
    "Action to next frame",
    JSON.stringify({ switch: percentiles(nav.revision), zoom: percentiles(nav.zoom) }),
  );
  assert.deepEqual(await painted(tab), ids);
  await memory("switched");
  await button(tab, "Notes").click();
  await tab.evaluate(attachProbe);
  const samples = [];
  for (let i = 0; i < 20; i++) {
    await button(tab, "Pen").click();
    const draw = await tab.evaluate(() => window.sample("draw"));
    assert.equal(draw.count, 3026);
    assert.equal(draw.writes, 1);
    samples.push(draw);
    await button(tab, "Eraser").click();
    const erase = await tab.evaluate(() => window.sample("erase"));
    assert.equal(erase.count, 3025);
    assert.equal(erase.writes, 0);
  }
  console.log(
    "Stroke",
    JSON.stringify(
      Object.fromEntries(
        ["start", "complete", "event", "frame"].map((key) => [
          key,
          percentiles(samples.map((row) => row[key])),
        ]),
      ),
    ),
  );
  await memory("edited");
  const writes = await tab.evaluate(() => window.payloads);
  assert.deepEqual(writes, { items: 20, images: sections, backgrounds: 1 });
  await button(tab, "Hide Review").click();
  await saved(tab);
  await button(tab, "Show Review").click();
  await saved(tab);
  assert.deepEqual(await tab.evaluate(() => window.payloads), writes);
  const counts = await app.counts(id);
  assert.deepEqual(counts, { items: 3025, backgrounds: 2, images: sections * 2, revisions: 2 });
  const stored = await app.inspect(id);
  assert.equal(
    stored.layers.reduce((n, layer) => n + layer.points, 0),
    60075,
  );
  assert.deepEqual(
    stored.layers.flatMap((layer) => layer.items),
    ids,
  );
  const reload = [];
  for (let i = 0; i < 10; i++) {
    await tab.reload();
    await tab.waitForFunction(
      () =>
        document.querySelectorAll("[data-stroke-id]").length === 3025 &&
        document.querySelector("canvas")?.width === 840,
    );
    reload.push(await tab.evaluate(() => performance.now()));
    await saved(tab);
    assert.deepEqual(await painted(tab), ids);
  }
  await memory("reloaded");
  console.log(
    "After edits",
    JSON.stringify({
      counts,
      writesSinceOpeningSecondTab: writes,
      reload: percentiles(reload),
      heapMiB: heap,
    }),
  );
  assert.deepEqual(app.blocked, []);
  assert.deepEqual(app.errors, []);
} finally {
  await browser.close();
}
