import assert from "node:assert/strict";
import { chromium } from "playwright";
import { environment, harness, round, summary } from "./harness.mjs";

const openPage = await harness("selection.tsx");
const browser = await chromium.launch();
try {
  environment(browser);
  const page = await openPage(browser);
  const client = await page.context().newCDPSession(page);
  const button = (name) => page.getByRole("button", { name, exact: true });
  const click = (name) => button(name).click();
  const painted = () =>
    page.evaluate(() =>
      Array.from(
        document.querySelectorAll("[data-stroke-id],[data-text-id]"),
        (node) => node.dataset.strokeId ?? node.dataset.textId,
      ),
    );
  const heap = {};
  async function measure(stage) {
    assert.equal(await page.locator(".ProseMirror, [data-text-editor]").count(), 0);
    await client.send("HeapProfiler.collectGarbage");
    const { usedSize } = await client.send("Runtime.getHeapUsage");
    heap[stage] = round(usedSize / 2 ** 20);
  }

  const { left, all } = await page.evaluate(() => window.mount());
  await page.locator("[data-text-id]").first().waitFor();
  await click("Notes");
  await click("Select");
  await click("Lasso");
  const initial = await painted();
  assert.equal(initial.length, 3055);
  assert.equal(all.length, 3030);
  assert.deepEqual(initial.slice(0, 3030), all);
  assert.equal(await page.locator("[data-text-id]").count(), 30);
  await measure("loaded");
  for (const [right, expected] of [
    [0, left],
    [410, all],
  ]) {
    const preview = [],
      release = [];
    for (let i = 0; i < 10; i++) {
      const result = await page.evaluate(({ right, expected }) => window.lasso(right, expected), {
        right,
        expected,
      });
      preview.push(...result.preview);
      release.push(result.release);
    }
    console.log(
      "Lasso",
      expected.length,
      "IDs verified at the end of each trace and after release",
      JSON.stringify({
        preview: summary(preview),
        release: summary(release),
      }),
    );
  }
  await click("Eraser");
  await measure("cleared");
  for (let i = 0; i < 12; i++) await page.evaluate((y) => window.sweep(y), -245 + i * 42);
  const survivors = await painted();
  assert.equal(initial.length - survivors.length, 1200);
  assert.equal(await page.locator("[data-text-id]").count(), 30);
  assert.deepEqual(survivors.slice(-25), initial.slice(-25));
  await measure("erased");
  for (let i = 0; i < 12; i++) await click("Undo");
  assert.deepEqual(await painted(), initial);
  await measure("restored");
  await click("Actions for Notes");
  await page.getByRole("menuitem", { name: "Delete", exact: true }).click();
  await click("Delete layer");
  assert.deepEqual(await painted(), initial.slice(-25));
  await measure("removedLayer");
  await click("Undo");
  assert.deepEqual(await painted(), initial);
  assert.equal(await button("Redo").isEnabled(), true);
  await measure("recoveredLayer");
  await click("Notes");
  await click("Pen");
  await page.getByRole("application").click({ position: { x: 10, y: 10 } });
  assert.equal(await button("Redo").isDisabled(), true);
  assert.equal((await painted()).length, initial.length + 1);
  await measure("branched");
  console.log(
    "Strokes erased",
    initial.length - survivors.length,
    "JS heap in MiB after GC",
    JSON.stringify(heap),
  );
} finally {
  await browser.close();
}
