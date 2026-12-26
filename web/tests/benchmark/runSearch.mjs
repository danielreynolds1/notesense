import assert from "node:assert/strict";
import { replaceMarkdown, verifyCases } from "../../../server/dist/tests/workload.js";
import { compareIndex } from "../../../server/dist/tests/measure.js";
import { gate, summarize } from "./searchTrace.mjs";
import { start, calibrate, rareStep, resync, step, trials } from "./searchWorkload.mjs";
import { cancelled, concurrent } from "./searchLoad.mjs";

const cleanup = [];
try {
  const env = await start(cleanup);
  const { driver, db, info } = env;
  const four = rareStep("Dolphin");
  const cold = await driver.one(...four);
  const calibration = await calibrate(driver, four);
  const queries = ["the", "a", "ph", "zzzznoresults"];
  const controls = queries.map((q) => step(db, q));
  // An opt-in stall can prove the real release command rejects a slow
  // frame. It can only add time and never changes the gate.
  const paintDelay = Number(process.env.NOTESENSE_BENCH_PAINT_MS ?? 0);
  assert.ok(Number.isSafeInteger(paintDelay) && paintDelay >= 0 && paintDelay <= 1000);
  const first = await trials(driver, [[...four, { paintDelay }]], controls);
  const before = performance.now();
  const replacement = await replaceMarkdown(db);
  const replaceMs = performance.now() - before;
  verifyCases(db, true);
  await resync(env, replacement.version);
  const three = rareStep("Dolphin", true),
    inside = rareStep("olph", true);
  const second = await trials(
    driver,
    [three, inside],
    queries.map((q) => step(db, q)),
  );
  const required = {
    fourDolphin: first.results[0],
    threeDolphin: second.results[0],
    threeOlph: second.results[1],
  };
  const rare = Object.fromEntries(Object.entries(required).map(([k, v]) => [k, summarize(v)]));
  console.error(
    "Input to presentation p95 · " +
      Object.entries(rare)
        .map(([k, v]) => k + " " + v.total.p95 + " ms")
        .join(" · "),
  );
  gate(required);
  const diagnostics = Object.fromEntries(
    ["common", "one", "two", "miss"].map((k, i) => [
      k,
      { query: queries[i], ...summarize([...first.interleaved[i], ...second.interleaved[i]]) },
    ]),
  );
  const deep = await driver.batch(Array.from({ length: 11 }, (_, i) => step(db, "the", i)));
  diagnostics.deep = summarize(deep.slice(1));
  diagnostics.cancelled = await cancelled(env, three);
  diagnostics.concurrent = await concurrent(env, three);
  verifyCases(db, true);
  assert.equal(info.active, 50000);
  console.error("Rebuilding the disposable index and measuring a whole-word baseline");
  const costs = compareIndex(db);
  console.log(
    JSON.stringify(
      { info, calibration, cold, rare, diagnostics, costs: { ...costs, replaceMs } },
      null,
      2,
    ),
  );
} finally {
  for (const close of cleanup.reverse()) await close();
}
