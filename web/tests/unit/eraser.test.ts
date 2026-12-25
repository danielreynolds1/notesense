import { expect, test } from "vitest";
import { eraserPath } from "../../src/model/eraser";
import { createStroke } from "../../src/model/ink";

const brush = { tool: "pen", width: 4, opacity: 1, colour: "black" } as const;
const origin = { x: 0, y: 0 };
const dot = createStroke("dot", brush, [origin]);
const line = createStroke("line", brush, [
  { x: -50, y: 0 },
  { x: 50, y: 0 },
]);

test.each([
  [0.5, 18],
  [1, 10],
  [2, 6],
])("at %sx the painted edge counts at %s page units", (zoom, limit) => {
  for (const [stroke, x] of [
    [dot, 0],
    [line, 50],
  ] as const) {
    const at = (x: number, y: number) => eraserPath([stroke], { x, y }, zoom).ids();
    expect(at(0, limit)).toEqual(new Set([stroke.id]));
    expect(at(0, limit + 0.001).size).toBe(0);
    expect(at(x + limit, 0)).toEqual(new Set([stroke.id]));
    expect(at(x + limit, 0.1).size).toBe(0);
    expect(at(-x - limit, 0)).toEqual(new Set([stroke.id]));
  }
});

test("an empty part of a bent stroke's bounds is not a hit", () => {
  const corner = createStroke("corner", brush, [origin, { x: 0, y: 50 }, { x: 50, y: 50 }]);
  const miss = eraserPath([corner], { x: 11, y: 0 }, 1);
  miss.add({ x: 50, y: 39.99 });
  expect(miss.ids().size).toBe(0);
  miss.add({ x: 10, y: 40 });
  expect(miss.ids()).toEqual(new Set(["corner"]));
});

test("a sweep catches sparse crossings, dots and parallel edge contact only once", () => {
  const parallel = createStroke("parallel", brush, [
    { x: 10, y: 15 },
    { x: 10, y: 25 },
  ]);
  const outside = createStroke("miss", brush, [
    { x: 10.01, y: 15 },
    { x: 10.01, y: 25 },
  ]);
  const strokes = [dot, line, parallel, outside];
  const start = { x: 0, y: -100 };
  const path = eraserPath(strokes, start, 1);
  const first = path.ids();
  path.add({ x: 0, y: 100 });
  path.add(start);
  expect(first.size).toBe(0);
  expect(path.ids()).toEqual(new Set(["dot", "line", "parallel"]));
  expect(strokes).toHaveLength(4);
});

test("a tap picks the last stroke in paint order and jitter cannot erase through it", () => {
  const strokes = [line, dot];
  const path = eraserPath(strokes, origin, 2);
  const tap = path.ids();
  path.add(origin);
  path.add({ x: 1.5, y: 0 });
  path.add(origin);
  expect(path.ids()).toEqual(new Set(["dot"]));
  path.add({ x: 1.51, y: 0 });
  path.add(origin);
  expect(path.ids()).toEqual(new Set(["dot", "line"]));
  expect(tap).toEqual(new Set(["dot"]));
  expect(eraserPath([dot, line], origin, 2).ids()).toEqual(new Set(["line"]));
});

test("movement below the drag threshold is included when a sweep starts", () => {
  const path = eraserPath([dot], { x: 12, y: 0 }, 1);
  path.add({ x: 9, y: 0 });
  expect(path.ids().size).toBe(0);
  path.add({ x: 20, y: 0 });
  expect(path.ids()).toEqual(new Set(["dot"]));
});

test("a zero-length segment can be hit without dividing by its length", () => {
  const repeated = createStroke("same", brush, [origin, origin]);
  expect(eraserPath([repeated], { x: 6, y: 8 }, 1).ids()).toEqual(new Set(["same"]));
  expect(eraserPath([repeated], { x: 6, y: 8.01 }, 1).ids().size).toBe(0);
});
