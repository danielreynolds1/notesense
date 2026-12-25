import { expect, test } from "vitest";
import { createStroke, strokePath, type Brush } from "../../src/model/ink";

const brush: Brush = { tool: "pen", colour: "#272730", width: 4, opacity: 1 };

test("a tap with repeated samples makes one round dot at its precise page position", () => {
  const point = { x: -80.5, y: -40 };
  const path = strokePath(point, 2);
  path.add({ ...point });
  const dot = createStroke("i", brush, path.points());
  expect(dot.points).toEqual([point]);
  expect(dot.bounds).toEqual({ left: -82.5, top: -42, right: -78.5, bottom: -38 });
});

test("smooths noise once, keeping the press, current tip and previous snapshots", () => {
  const start = { x: -4, y: 0 };
  const middle = { x: 0, y: 1 };
  const end = { x: 4, y: 0 };
  const path = strokePath(start, 1);
  path.add(middle);
  const preview = path.points();
  path.add({ ...middle });
  path.add(end);
  path.add(end);
  const line = createStroke("s", brush, path.points());
  expect(preview).toEqual([start, middle]);
  expect(line.points).toEqual([start, { x: 0, y: 0.5 }, end]);
  expect(line.bounds).toEqual({ left: -6, top: -2, right: 6, bottom: 2.5 });
  expect(path.points()).toEqual(line.points);
});

test("an exact corner and a reversal keep their original positions", () => {
  const origin = { x: 0, y: 0 };
  const corner = { x: 4, y: 0 };
  const turn = { x: 4, y: 5 };
  const path = strokePath(origin, 1);
  path.add(corner);
  path.add(turn);
  path.add(corner);
  expect(path.points()).toEqual([origin, corner, turn, corner]);
});

test.each([1, 2])("smoothing moves each point by at most one CSS pixel at zoom %s", (zoom) => {
  const path = strokePath({ x: -30, y: 0 }, zoom);
  path.add({ x: 0, y: 10 });
  path.add({ x: 30, y: 0 });
  expect(path.points()[1]).toEqual({ x: 0, y: 10 - 1 / zoom });
});
