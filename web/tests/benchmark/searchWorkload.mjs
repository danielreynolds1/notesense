import assert from "node:assert/strict";
import { expected } from "../../../integration/workload.mjs";
import { profile } from "./searchDriver.mjs";
import { cancelled } from "./searchLoad.mjs";
import { distribution, gate, rare, reference, summarize } from "./searchTrace.mjs";

const four = ["Dolphin", expected],
  three = ["Dolphin", expected.slice(1)],
  inside = ["olph", expected.slice(1)];
const controls = [
  ["sightings", [expected[3]]],
  ["bottlenosedolphins", [expected[2]]],
  ["Identify Dolphin", [expected[1]]],
  ["absent-search-9967", []],
];

export async function phase(env, relay, engine, after, count = 100) {
  const started = performance.now();
  const { context, page } = await env.signed("Both", { viewport: { width: 1440, height: 1000 } });
  try {
    assert.equal(await page.locator("[data-page-id]").count(), 20);
    const onboardingMs = performance.now() - started;
    const driver = await profile(page, engine, relay);
    const queries = after ? [three, inside] : [four];
    const cold = await driver.one(...queries[0]);
    const calibration = after ? undefined : await calibrate(driver, four, env.dir);
    const { results, interleaved } = await trials(driver, queries, controls, count);
    const diagnostics = after ? await cancelled(driver, page, three) : undefined;
    const cases = after
      ? { threeDolphin: results[0], threeOlph: results[1] }
      : { fourDolphin: results[0] };
    return {
      cases,
      details: {
        onboardingMs,
        cold,
        calibration,
        diagnostics,
        controls: Object.fromEntries(controls.map(([q], i) => [q, summarize(interleaved[i])])),
      },
    };
  } finally {
    await context.close();
  }
}

export async function calibrate(driver, first, dir) {
  const baseline = await driver.batch([first, first, first]);
  const extra = 90;
  const input = await driver.one(...first, { inputDelay: extra });
  await driver.network(reference.latency + extra);
  const delayed = await driver.one(...first);
  await driver.network();
  const paint = await driver.one(...first, { paintDelay: extra });
  const median = distribution(baseline.map((s) => s.total)).p50;
  assert.ok(input.delay >= extra + 20 && input.total >= median + 50, "Input delay was skipped");
  assert.ok(
    delayed.transport >= reference.latency + extra - 3 && delayed.total >= median + 50,
    "Network delay was skipped",
  );
  assert.ok(paint.paint >= extra && paint.total >= median + 50, "Paint delay was skipped");
  const original = dir.config.delayMs;
  dir.config.delayMs = 130;
  const slow = await driver.one(...first);
  dir.config.delayMs = original;
  assert.ok(slow.directory >= 250 && slow.total > 300, "Membership delay was skipped");
  const delayedSet = Object.fromEntries(rare.map((name) => [name, Array(100).fill(slow)]));
  assert.throws(() => gate(delayedSet), /budget/);
  const sweep = [];
  const prior = dir.config.pageSize;
  try {
    for (const [pageSize, delayMs] of [
      [999, 0],
      [999, 25],
      [2, 10],
      [2, 25],
      [2, 50],
      [2, 90],
    ]) {
      dir.config.pageSize = pageSize;
      dir.config.delayMs = delayMs;
      const calls = dir.config.lookups;
      const runs = await driver.batch(Array(5).fill(first));
      sweep.push({ pageSize, delayMs, calls: dir.config.lookups - calls, ...summarize(runs) });
    }
  } finally {
    dir.config.delayMs = original;
    dir.config.pageSize = prior;
  }
  return {
    sweep,
    slowDirectoryMs: slow.directory,
    slowTotalMs: slow.total,
    baselineMs: median,
    extraMs: extra,
    inputMs: input.total,
    networkMs: delayed.total,
    paintMs: paint.total,
    observed: [input.delay, delayed.transport, paint.paint],
  };
}

export async function trials(driver, queries, controls, count = 100) {
  const results = queries.map(() => []);
  const interleaved = controls.map(() => []);
  const warmups = count === 100 ? 10 : 2;
  for (let i = 0; i < warmups; i++) for (const args of queries) await driver.type(...args);
  for (let base = 0; base < count; base += 10) {
    const steps = [],
      dest = [];
    for (let i = base; i < base + 10; i++) {
      for (const [n, args] of queries.entries()) {
        steps.push(args);
        dest.push(results[n]);
      }
      const control = i % controls.length;
      steps.push(controls[control]);
      dest.push(interleaved[control]);
    }
    const samples = await driver.batch(steps);
    for (const [n, sample] of samples.entries()) dest[n].push(sample);
    console.error(queries.map(([q]) => q).join(" / ") + " · " + (base + 10) + " trials each");
  }
  for (const samples of results) {
    const observed = summarize(samples);
    assert.ok(
      samples.every((s) => s.transport >= reference.latency - 2 && s.directory >= 48) &&
        observed.transport.p50 >= reference.latency,
      "The reference network was not applied",
    );
  }
  return { results, interleaved };
}
