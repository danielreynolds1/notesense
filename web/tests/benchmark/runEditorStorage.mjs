import assert from "node:assert/strict";
import { chromium } from "playwright";
import { attachProbe } from "./editorProbe.mjs";
import { environment, percentiles, round } from "./harness.mjs";
import { button, painted, production, saved } from "./production.mjs";

const browser = await chromium.launch();
try {
  environment(browser);
  const context = await browser.newContext({ viewport: { width: 1120, height: 775 } });
  const app = await production(context);
  await app.seed("dense");
  const tab = await app.open();
  const client = await context.newCDPSession(tab);
  const heap = {};
  async function measureHeap(stage) {
    await client.send("HeapProfiler.collectGarbage");
    heap[stage] = round((await client.send("Runtime.getHeapUsage")).usedSize / 2 ** 20);
  }
  await saved(tab);
  const initial = await painted(tab);
  assert.equal(initial.length, 3025);
  await button(tab, "Notes").click();
  await tab.evaluate(attachProbe);
  await measureHeap("initial");
  const samples = { draw: [], visibility: [], erase: [] };
  let shown = true;
  for (let i = 0; i < 20; i++) {
    for (const action of Object.keys(samples)) {
      if (action !== "visibility") await button(tab, action === "draw" ? "Pen" : "Eraser").click();
      const row = await tab.evaluate((action) => window.sample(action), action);
      if (action === "visibility") shown = !shown;
      assert.equal(row.writes, action === "draw" ? 1 : 0);
      assert.equal(row.count, 3000 + (shown ? 25 : 0) + (action === "erase" ? 0 : 1));
      samples[action].push(row);
    }
  }
  assert.deepEqual(await painted(tab), initial);
  for (const [action, rows] of Object.entries(samples)) {
    console.log(
      action,
      JSON.stringify({
        writes: rows[0].writes,
        ...Object.fromEntries(
          ["start", "complete", "event", "frame"].map((key) => [
            key,
            percentiles(rows.map((row) => row[key])),
          ]),
        ),
      }),
    );
  }
  await button(tab, "Pen").click();
  const burst = await tab.evaluate(() => window.burst());
  assert.equal(burst.count, 3145);
  assert.equal(burst.writes, 120);
  const all = await painted(tab);
  assert.equal(new Set(all).size, 3145);
  const stored = await app.inspect("test");
  assert.deepEqual(
    stored.layers.flatMap((layer) => layer.items),
    all,
  );
  assert.equal(
    stored.layers.reduce((n, layer) => n + layer.points, 0),
    60_195,
  );
  await measureHeap("afterBurst");
  await button(tab, "Pages, Dense").click();
  await button(tab, "New page").click();
  await saved(tab);
  await measureHeap("switched");
  await button(tab, "Pages, Untitled page").click();
  await tab.getByRole("dialog").getByText("Dense", { exact: true }).click();
  await button(tab, "Pages, Dense").waitFor();
  assert.deepEqual(await painted(tab), all);
  await measureHeap("returned");
  const reopen = [];
  for (let i = 0; i < 20; i++) {
    await tab.reload();
    await tab.waitForFunction(
      (count) => document.querySelectorAll("[data-stroke-id]").length === count,
      all.length,
    );
    reopen.push(await tab.evaluate(() => performance.now()));
    assert.deepEqual(await painted(tab), all);
  }
  await measureHeap("reloaded");
  assert.deepEqual(app.errors, []);
  console.log(
    "Burst, reopen and retained heap",
    JSON.stringify({
      burst: { taps: burst.writes, commits: burst.commits, tenTaps: percentiles(burst.intervals) },
      reloadMs: percentiles(reopen),
      heapMiB: heap,
    }),
  );
} finally {
  await browser.close();
}
