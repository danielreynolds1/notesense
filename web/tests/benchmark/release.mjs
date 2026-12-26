import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { button, painted, production, saved } from "./production.mjs";
import { analysisRelease } from "./analysisRelease.mjs";

const profile = await mkdtemp(join(tmpdir(), "notesense-release-"));
const launch = () =>
  chromium.launchPersistentContext(profile, { viewport: { width: 1120, height: 775 } });
async function command(tab, name) {
  await button(tab, "Actions for Findings").click();
  await tab.getByRole("menuitem", { name, exact: true }).click();
  await saved(tab);
}
async function select(tab, title) {
  await button(tab, /^Pages, /).click();
  await tab.getByRole("searchbox").fill(title);
  await tab.keyboard.press("Enter");
  await button(tab, "Pages, " + title).waitFor();
  await saved(tab);
}
async function hit(tab, selector) {
  const box = await tab.locator(selector).boundingBox();
  assert.ok(box);
  await tab.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function firstVisit() {
  const context = await launch();
  try {
    const app = await production(context);
    await app.seed("mixed");
    const tab = await app.open();
    await command(tab, "Move up");
    await button(tab, "Hide Findings").click();
    await saved(tab);
    await button(tab, "Notes").click();
    await tab.getByRole("application").focus();
    for (let i = 0; i < 15; i++) await tab.keyboard.press("ArrowRight");
    assert.deepEqual(await painted(tab), []);
    await button(tab, "Pages, Shaft alignment").click();
    await button(tab, "New page").click();
    await saved(tab);
    await button(tab, "Pages, Untitled page").click();
    await button(tab, "Rename page").click();
    await tab.getByRole("textbox", { name: "Page title" }).fill("Thermal survey");
    await button(tab, "Rename").click();
    await button(tab, "Close pages").click();
    await button(tab, "Pen").click();
    await tab.getByRole("application").click();
    await saved(tab);
    const dots = await painted(tab);
    assert.equal(dots.length, 1);
    const a = await app.inspect("page");
    assert.deepEqual(a.place, { selectedLayerId: "notes", centre: { x: 960, y: 0 }, zoom: 1 });
    assert.deepEqual(
      a.layers.map((row) => row.id),
      ["notes", "hidden", "findings"],
    );
    assert.equal(a.layers[2].locked, true);
    assert.equal(a.layers[2].visible, false);
    assert.deepEqual(
      a.layers.flatMap((row) => row.items),
      ["line", "distant", "label", "highlight"],
    );
    const second = await app.open();
    await button(second, "Save details, Read-only").waitFor();
    assert.deepEqual(await painted(second), dots);
    await button(second, "Zoom in").click();
    assert.deepEqual(app.errors, []);
    return dots;
  } finally {
    await context.close();
  }
}

async function returnVisit(dots) {
  const context = await launch();
  try {
    const app = await production(context);
    const tab = await app.open();
    await button(tab, "Pages, Thermal survey").waitFor();
    await saved(tab);
    assert.deepEqual(await painted(tab), dots);
    assert.equal(await button(tab, "Undo").isEnabled(), false);
    await tab.getByText("100%", { exact: true }).waitFor();
    await select(tab, "Shaft alignment");
    assert.deepEqual(await painted(tab), []);
    assert.equal(await button(tab, "Notes").getAttribute("aria-pressed"), "true");
    await tab.getByText("X 960", { exact: true }).waitFor();
    await button(tab, "Show Findings").click();
    await button(tab, "Fit visible notes").click();
    await tab.getByText("X 40", { exact: true }).waitFor();
    await tab.getByText("Y 45", { exact: true }).waitFor();
    assert.deepEqual(await painted(tab), ["line", "label", "highlight"]);
    assert.equal(await tab.locator('[data-text-id="label"] strong').textContent(), "First");
    await command(tab, "Unlock");
    await button(tab, "Findings").click();
    await button(tab, "Text").click();
    await hit(tab, '[data-text-id="label"]');
    await button(tab, "Save details, Finish text to save").waitFor();
    await tab.keyboard.press("ControlOrMeta+a");
    await tab.keyboard.insertText("Edited");
    await button(tab, "Done").click();
    await saved(tab);
    assert.equal(await tab.locator('[data-text-id="label"]').textContent(), "Edited");
    await button(tab, "Eraser").click();
    await hit(tab, '[data-stroke-id="highlight"]');
    await saved(tab);
    assert.deepEqual(await painted(tab), ["line", "label"]);
    await button(tab, "Undo").click();
    await button(tab, "Show Draft").click();
    await button(tab, "Fit visible notes").click();
    await saved(tab);
    assert.deepEqual(await painted(tab), ["line", "distant", "label", "highlight"]);
    await select(tab, "Thermal survey");
    assert.deepEqual(await painted(tab), dots);

    // Inject a failure after the new payload was queued, then retry for real.
    await tab.evaluate(() => {
      const add = IDBObjectStore.prototype.add;
      IDBObjectStore.prototype.add = function (...args) {
        if (this.name === "revisions") {
          IDBObjectStore.prototype.add = add;
          throw new DOMException("Test quota", "QuotaExceededError");
        }
        return add.apply(this, args);
      };
    });
    await button(tab, "Pen").click();
    await tab.getByRole("application").click({ position: { x: 30, y: 30 } });
    await button(tab, "Save details, Save failed").click();
    await tab.getByText(/storage is full/).waitFor();
    await button(tab, "Retry saving Thermal survey").click();
    await button(tab, "Close pages").click();
    await saved(tab);
    const after = await painted(tab);
    assert.equal(after.length, 2);
    await tab.reload();
    await saved(tab);
    assert.deepEqual(await painted(tab), after);
    assert.deepEqual(app.errors, []);
  } finally {
    await context.close();
  }
}

try {
  const dots = await firstVisit();
  console.log(
    "Built editor saved two independent pages and protected the second tab. Browser closed.",
  );
  await returnVisit(dots);
  console.log(
    "Reopened the same profile. Verified selection, camera, Fit (40, 45), locks, editable text, erasure, distant notes, isolation and failed-save Retry across reload.",
  );
} finally {
  await rm(profile, { recursive: true, force: true });
}

await analysisRelease();
