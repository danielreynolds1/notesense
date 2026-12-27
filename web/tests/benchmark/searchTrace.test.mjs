import assert from "node:assert/strict";
import { test } from "node:test";
import { distribution, gate, mark, rare, timings, assertResults } from "./searchTrace.mjs";

const expected = [
  ["a", "report", "first", "Study Dolphin"],
  ["b", "title", null, "Dolphin"],
];
const sample = {
  id: 1,
  generation: 7,
  before: 0,
  inputGeneration: 7,
  finalGeneration: 7,
  finalValue: "Dolphin",
  query: "Dolphin",
  status: "online",
  rows: expected,
  bytes: 320,
  transfer: 620,
  requests: 1,
  delay: 35,
  request: 60,
  service: 5,
  database: 1,
  queue: 0.2,
  directory: 3,
};
const event = (name, ts, extra = {}) => ({ pid: 7, tid: 2, name, ts, ...extra });
const input = event(mark(1, "input"), 1000);
const ready = event(mark(1, "ready-7"), 100000);
const render = event("AnimationFrame::Render", 101000, { ph: "e", id2: { local: "result" } });
const paint = event("Paint", 103000, { ph: "X", args: { data: { nodeName: "SECTION" } } });
const presented = (frame = "result", ts = 111000) =>
  event("AnimationFrame::Presentation", ts, {
    id2: { local: frame },
    args: { begin_frame_id: { sequence_number: 20 } },
  });
const rendered = [input, ready, render, paint];

test("require the visible identity, field, matching edition, generation and a fresh request", () => {
  assertResults(sample, expected);
  assert.throws(() => assertResults(sample, expected, "elastic"), /round trip/);
  for (const fault of [
    { rows: [["wrong", "report", "first"], expected[1]] },
    { rows: expected.slice(1) },
    { rows: expected.toReversed() },
    { rows: [["a", "report", "old"], expected[1]] },
    { rows: [["a", "note", null], expected[1]] },
    { rows: [["a", "report", "first", "private"], expected[1]] },
    { generation: 1 },
    { finalGeneration: 9 },
    { directory: undefined },
    { queue: undefined },
    { fallback: 0.1 },
    { status: "loading" },
    { requests: 0 },
    { transfer: 0 },
  ])
    assert.throws(() => assertResults({ ...sample, ...fault }, expected));
});
test("only the matching presented frame ends a trial, including the final 11 ms after DOM update", () => {
  const measured = timings([...rendered, presented("caret", 104000), presented()], sample);
  assert.deepEqual(measured, {
    total: 110,
    delay: 35,
    request: 60,
    service: 5,
    transport: 55,
    database: 1,
    queue: 0.2,
    directory: 3,
    secondary: 0,
    dom: 4,
    paint: 11,
    bytes: 320,
    transfer: 620,
  });
  for (const bad of [
    [input, ready],
    [...rendered],
    [...rendered, presented("old")],
    [...rendered, { ...presented(), tid: 99 }],
    [...rendered, event(mark(1, "obsolete"), 108000), presented()],
    [...rendered, event(mark(2, "input"), 110000), presented()],
    [...rendered, presented("result", 5001000)],
  ])
    assert.throws(() => timings(bad, sample));
});
test("release requires 100 correct samples and unrounded nearest-rank p95 below 200 ms per case", () => {
  const times = Array.from({ length: 100 }, (_, i) => ({ total: i < 95 ? 199.999 : 290 }));
  const good = Object.fromEntries(rare.map((k) => [k, times]));
  gate(good);
  assert.equal(distribution(times.map((t) => t.total)).p95, 199.999);
  for (const name of rare) {
    assert.throws(() => gate({ ...good, [name]: times.slice(1) }), /100 trials/);
    assert.throws(() => gate({ ...good, [name]: times.with(94, { total: 200 }) }), /budget/);
    assert.throws(() => gate({ ...good, [name]: times.with(0, { total: NaN }) }), /invalid/);
  }
});
