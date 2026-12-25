import { assert, expect, test } from "vitest";
import { segmentBounds, type Point } from "../../src/model/geometry";
import { createStroke, type StrokePoints } from "../../src/model/ink";
import type { NoteItem, NoteLayer } from "../../src/model/page";
import { enclosedIds, itemAt, selectionPath, textAt } from "../../src/model/selection";
import { labelA, sketch, sketches } from "../fixtures/sketches";

function layer(...items: NoteItem[]): NoteLayer {
  return { id: "layer", name: "Notes", visible: true, locked: false, items };
}
function line(id: string, points: StrokePoints, width = 4) {
  return createStroke(id, { ...sketch.brush, width }, points);
}
const box = { ...labelA, bounds: { left: 1, top: 1, right: 9, bottom: 9 } };
const at = (x: number, y: number): Point => ({ x, y });
const shape = (points: Point[]) => ({ kind: "lasso", points }) as const;
const square = [at(0, 0), at(10, 0), at(10, 10), at(0, 10)];

test("text and selection pick front to back within a single editable layer", () => {
  const u = line("u", [at(1, 1), at(1, 10), at(9, 10), at(9, 1)]);
  const dot = line("dot", [at(5, 5)]);
  const notes = layer({ ...box, id: "lower" }, box, u, dot);
  expect(itemAt(notes, at(5, 3))).toBe(dot);
  expect(itemAt(notes, at(5, 2.9))).toBe(box);
  expect(itemAt(notes, at(1, 1))).toBe(u);
  expect(textAt(notes, at(1, 1))).toBe(box);
  expect(textAt(notes, at(5, 3))).toBe(box);
  expect(itemAt(notes, at(-1, 1))).toBe(u);
  expect(itemAt(notes, at(-1, 0))).toBeUndefined();
  expect(itemAt({ ...notes, locked: true }, at(5, 5))).toBeUndefined();
  expect(textAt({ ...notes, visible: false }, at(5, 5))).toBeUndefined();
  const [base, top] = sketches.layers;
  assert.isDefined(base);
  assert.isDefined(top);
  expect(itemAt(base, at(-90, 0))?.id).toBe("sketch");
  expect(itemAt(top, at(-90, 0))?.id).toBe("above");
});

test("rectangle includes complete painted bounds from either direction, including contact", () => {
  const dot = line("dot", [at(3, 5)]);
  for (const [first, last] of [
    [at(1, 1), at(9, 9)],
    [at(9, 9), at(1, 1)],
  ] as const) {
    expect(
      enclosedIds(layer(box, dot), { kind: "rectangle", bounds: segmentBounds(first, last) }),
    ).toEqual(new Set(["labelA", "dot"]));
  }
  expect(
    enclosedIds(layer(box, dot), {
      kind: "rectangle",
      bounds: segmentBounds(at(1.1, 0), at(10, 10)),
    }),
  ).toEqual(new Set());
});

test("lasso closes in either direction, cancels retraced edges with extra samples and rejects empty areas", () => {
  const notes = layer(box);
  for (const trace of [
    square,
    square.toReversed(),
    [...square, at(0, 5), at(8, 5), at(3, 5), at(0, 5)],
    [at(1, 1), at(9, 1), at(9, 9), at(1, 9)],
  ]) {
    expect(enclosedIds(notes, shape(trace))).toEqual(new Set(["labelA"]));
  }
  for (const trace of [
    [],
    [at(0, 0)],
    [at(0, 0), at(10, 10)],
    [at(0, 0), at(3, 3), at(10, 10)],
    [...square, ...square],
  ]) {
    expect(enclosedIds(notes, shape(trace)).size).toBe(0);
  }
});

test("a U fits in a concave lasso even when a segment joining two inside points crosses out", () => {
  const u = line("u", [at(2, 2), at(2, 12), at(12, 12), at(12, 2)]);
  const crossing = line("crossing", [at(2, 2), at(12, 2)]);
  const trace = shape([
    at(0, 0),
    at(4, 0),
    at(4, 10),
    at(10, 10),
    at(10, 0),
    at(14, 0),
    at(14, 14),
    at(0, 14),
  ]);
  expect(enclosedIds(layer(u, crossing), trace)).toEqual(new Set(["u"]));
});

test("a box excludes an inward notch and an interior hole even if the corners and centre fit", () => {
  const notes = layer(box);
  const notch = shape([
    at(0, 0),
    at(2, 0),
    at(2, 4),
    at(3, 4),
    at(3, 0),
    at(10, 0),
    at(10, 10),
    at(0, 10),
  ]);
  expect(enclosedIds(notes, notch).size).toBe(0);
  const hole = shape([...square, at(0, 0), at(2, 2), at(3, 2), at(3, 3), at(2, 3), at(2, 2)]);
  expect(enclosedIds(notes, hole).size).toBe(0);
  expect(enclosedIds(notes, shape([at(0, 2), at(2, 0), at(10, 0), at(10, 10), at(0, 10)]))).toEqual(
    new Set(["labelA"]),
  );
});

test("dot enclosure includes a tangent at radius two and excludes a cut at 1.9", () => {
  const trace = shape([...square, at(0, 8), at(2, 8), at(2, 2), at(0, 2)]);
  const notes = layer(line("inside", [at(4, 5)]), line("clipped", [at(3.9, 5)]));
  expect(enclosedIds(notes, trace)).toEqual(new Set(["inside"]));
});

test("release reuses a stationary preview but includes a new final sample", () => {
  const path = selectionPath(layer(box), at(0, 0), "lasso", undefined);
  path.add(at(10, 0));
  path.add(at(10, 10));
  const partial = path.snapshot();
  expect(partial.ids.size).toBe(0);
  path.add(at(10, 10));
  expect(path.snapshot()).toBe(partial);
  path.add(at(0, 10));
  expect(path.snapshot().ids).toEqual(new Set(["labelA"]));
  expect(partial.outline).toEqual(shape(square.slice(0, 3)));
});

test("both shapes leave the connecting arrow and second sketch out of the set", () => {
  const [notes] = sketches.layers;
  assert.isDefined(notes);
  const start = at(-110, -55),
    end = at(35, 30);
  const expected = new Set(["sketch", "underline", "labelA"]);
  expect(enclosedIds(notes, { kind: "rectangle", bounds: segmentBounds(start, end) })).toEqual(
    expected,
  );
  expect(enclosedIds(notes, shape([start, at(35, -55), end, at(-110, 30)]))).toEqual(expected);
});
