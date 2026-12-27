// Offline audit of a saved *controlled* comparison. This establishes no claim
// about production or a live Entra tenant. Run after installing integration deps.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { oracle, seed } from "./workload.mjs";
import { gate, rare, reference, summarize } from "../web/tests/benchmark/searchTrace.mjs";

const path = process.argv[2];
assert.ok(path, "Supply the benchmark JSON or .json.gz path");
const input = readFileSync(path);
const { info, load, trials, results, details, elastic } = JSON.parse(
  path.endsWith(".gz") ? gunzipSync(input) : input,
);
assert.equal(info.release, true);
assert.equal(info.seed, seed);
assert.equal(info.active, 50000);
assert.equal(info.denied, 1024);
assert.ok(Math.abs(info.words / info.active - 500) < 6);
assert.deepEqual(info.network, reference);
assert.deepEqual(info.membership, { calls: 2, delayMsPerCall: 25 });
assert.ok(info.plans.index.some((line) => line.includes("Bitmap Index Scan on fragment_infix")));
assert.equal(elastic.build.indexed, info.active + info.denied);
assert.equal(elastic.update.indexed, 1);
assert.equal(elastic.first.indexed + elastic.last.indexed, 0);
for (const corrected of [false, true]) {
  const expected = corrected ? info.corrected : info.identities;
  for (const who of ["Sam", "Mei", "Both", "Jo"]) {
    for (const term of ["Dolphin", "olph"])
      assert.deepEqual(expected[who + " " + term], oracle(who, corrected));
  }
}
const audit = {};
for (const backend of ["postgres", "elastic"]) {
  const batch = trials[backend];
  const diagnostics = details[backend].corrected.diagnostics;
  assert.equal(diagnostics.aborted, 10);
  assert.equal(details[backend].initial.calibration.sweep.length, 6);
  audit[backend] = {};
  for (const name of rare) {
    const cases = batch[name];
    assert.equal(cases.length, info.samples);
    const expected = oracle("Both", name !== "fourDolphin");
    for (const sample of cases) {
      assert.equal(sample.query, name === "threeOlph" ? "olph" : "Dolphin");
      assert.deepEqual(sample.rows, expected);
      assert.ok(sample.transfer > 0 && sample.bytes > 0 && sample.total < 5000);
      assert.ok(backend === "elastic" ? sample.secondary > 0 : sample.secondary === 0);
      const duration = sample.delay + sample.request + sample.dom + sample.paint;
      assert.ok(Math.abs(duration - sample.total) < 0.001, "timing boundary mismatch");
    }
    const sorted = cases.map((v) => v.total).sort((a, b) => a - b);
    assert.deepEqual(results[backend][name], {
      ...summarize(cases),
      totalsMs: cases.map((v) => v.total),
    });
    audit[backend][name] = {
      count: sorted.length,
      p95: sorted[Math.ceil(sorted.length * 0.95) - 1],
      max: sorted.at(-1),
    };
  }
}
assert.equal(load.fanout, 16);
assert.equal(load.writes.length, 24);
assert.equal(load.uploads.length, 24);
assert.ok(load.reads >= 32);
assert.equal(load.checkpoint.pending, 0);
assert.equal(load.checkpoint.position, load.checkpoint.confirmed);
console.log(JSON.stringify(audit));
gate(trials.postgres);
console.log(
  "Controlled PostgreSQL timings and paired results verified. Live tenant approval is separate.",
);
