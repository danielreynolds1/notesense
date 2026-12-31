import assert from "node:assert/strict";

export const reference = {
  offline: false,
  latency: 50,
  downloadThroughput: 20e6 / 8,
  uploadThroughput: 5e6 / 8,
};
export const rare = ["fourDolphin", "threeDolphin", "threeOlph"];
export const mark = (id, stage) => "ns-search-" + id + "-" + stage;

export function distribution(samples) {
  assert.ok(samples.length && samples.every(Number.isFinite), "Missing or invalid sample");
  const values = samples.toSorted((a, b) => a - b);
  const p = (rank) => Number(values[Math.ceil((values.length * rank) / 100) - 1].toFixed(3));
  return { p50: p(50), p95: p(95), p99: p(99) };
}
export function gate(results) {
  for (const name of rare) {
    const samples = results[name];
    assert.ok(samples?.length >= 100, name + " requires at least 100 trials");
    const times = samples.map((s) => s.total).sort((a, b) => a - b);
    assert.ok(
      times.every((value) => Number.isFinite(value) && value > 0),
      name + " invalid duration",
    );
    const p95 = times[Math.ceil(times.length * 0.95) - 1];
    assert.ok(p95 < 200, name + " p95 " + p95 + " ms exceeds the <200 ms budget");
  }
}

export function assertResults(sample, expected, engine = "postgres") {
  assert.equal(sample.finalGeneration, sample.generation, "Obsolete final generation");
  assert.equal(sample.finalValue, sample.query, "Obsolete final input");
  for (const name of ["directory", "queue", "database", "service"])
    assert.ok(Number.isFinite(sample[name]) && sample[name] >= 0, "Missing " + name);
  if (["Dolphin", "olph"].includes(sample.query)) {
    assert.equal(sample.fallback, undefined, "Unexpected fallback in a rare trial");
    if (engine === "elastic") assert.ok(sample.secondary > 0, "Missing Elasticsearch round trip");
    else assert.equal(sample.secondary, undefined, "Unexpected secondary request");
  }
  assert.equal(sample.status, "online", "Not a complete online result");
  assert.ok(
    (sample.continuation
      ? sample.generation === sample.before
      : sample.generation > sample.before) && sample.generation === sample.inputGeneration,
    "Obsolete result generation",
  );
  assert.deepEqual(sample.rows, expected, "Wrong page IDs, order, fields, revision or excerpts");
  assert.equal(sample.requests, 1, "Each trial must issue exactly one uncached final search");
  assert.ok(sample.bytes > 0 && sample.transfer > 0, "Missing network transfer");
}

// A user timing mark alone cannot end a trial. Join the paint to its Chromium
// rendering update, then follow that exact frame ID to presentation. Ignore
// unrelated input/caret frames and never substitute a later frame on timeout.
export function timings(events, sample) {
  const marker = (name) => {
    const found = events.filter((e) => e.name === mark(sample.id, name));
    assert.equal(found.length, 1, "Missing or duplicate " + name + " marker");
    return found[0];
  };
  const start = marker("input");
  const ready = marker("ready-" + sample.generation);
  assert.equal(start.pid, ready.pid);
  assert.equal(start.tid, ready.tid);
  assert.ok(ready.ts > start.ts);
  const next = events.find(
    (e) =>
      e.ts > start.ts &&
      e.pid === start.pid &&
      e.tid === start.tid &&
      e.name.startsWith("ns-search-") &&
      e.name.endsWith("-input"),
  );
  const thread = events.filter(
    (e) =>
      e.pid === ready.pid && e.tid === ready.tid && e.ts >= ready.ts && (!next || e.ts < next.ts),
  );
  const paint = thread.find(
    (e) => e.name === "Paint" && e.ph === "X" && /^SECTION\b/.test(e.args?.data?.nodeName),
  );
  assert.ok(
    paint,
    "Correct results never painted " +
      sample.query +
      " " +
      JSON.stringify([
        ...new Set(thread.filter((e) => e.name === "Paint").map((e) => e.args?.data?.nodeName)),
      ]).slice(0, 500),
  );
  const render = thread.findLast(
    (e) => e.name === "AnimationFrame::Render" && e.ph === "e" && e.ts <= paint.ts,
  );
  assert.ok(render?.id2?.local, "Missing rendering update for the result paint");
  const frame = thread.find(
    (e) =>
      e.name === "AnimationFrame::Presentation" &&
      e.ts >= paint.ts &&
      e.id2?.local === render.id2.local,
  );
  assert.ok(frame && frame.args?.begin_frame_id, "Missing presentation for the result frame");
  assert.ok(
    !thread.some((e) => e.ts < frame.ts && e.name === mark(sample.id, "obsolete")),
    "Obsolete frame",
  );
  const total = (frame.ts - start.ts) / 1000;
  assert.ok(total < 5000, "Timed out waiting for result presentation");
  const {
    delay,
    request,
    service,
    directory,
    queue,
    database,
    secondary = 0,
    bytes,
    transfer,
  } = sample;
  const transport = request - service;
  const dom = (ready.ts - start.ts) / 1000 - delay - request;
  const paintMs = (frame.ts - ready.ts) / 1000;
  assert.ok(
    delay >= 0 &&
      request >= 0 &&
      service + 0.1 >= database + queue + directory + secondary &&
      database >= 0 &&
      paintMs >= 0 &&
      dom >= -1,
    "Inconsistent trace clocks",
  );
  return {
    total,
    delay,
    request,
    transport,
    service,
    directory,
    queue,
    database,
    secondary,
    dom,
    paint: paintMs,
    bytes,
    transfer,
  };
}

export function summarize(samples) {
  assert.ok(samples.length);
  return {
    trials: samples.length,
    ...Object.fromEntries(
      Object.keys(samples[0])
        .filter((key) => typeof samples[0][key] === "number")
        .map((field) => [field, distribution(samples.map((s) => s[field]))]),
    ),
  };
}

export async function trace(cdp, run) {
  const events = [];
  const keep = new Set(["AnimationFrame::Render", "AnimationFrame::Presentation", "Paint"]);
  const collect = ({ value }) => {
    for (const e of value) if (keep.has(e.name) || e.name.startsWith("ns-search-")) events.push(e);
  };
  cdp.on("Tracing.dataCollected", collect);
  await cdp.send("Tracing.start", {
    categories: "blink.user_timing,devtools.timeline",
    transferMode: "ReportEvents",
  });
  let samples;
  try {
    samples = await run();
  } finally {
    const complete = new Promise((resolve) => cdp.once("Tracing.tracingComplete", resolve));
    await cdp.send("Tracing.end");
    const { dataLossOccurred } = await complete;
    cdp.off("Tracing.dataCollected", collect);
    assert.ok(!dataLossOccurred, "Chromium lost trace events");
  }
  events.sort((a, b) => a.ts - b.ts);
  return samples.map((sample) => ({
    ...timings(events, sample),
    inputGeneration: sample.inputGeneration,
    query: sample.query,
    rows: sample.rows,
  }));
}
