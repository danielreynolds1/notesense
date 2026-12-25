import { expect, test } from "vitest";
import { intersects, union } from "../../src/model/geometry";

const frame = { left: -10, top: -4, right: 5, bottom: 8 };
const point = { left: -10, top: -4, right: -10, bottom: -4 };

test("partial intersections extend the combined bounds on either axis", () => {
  const other = { left: -20, top: 2, right: 0, bottom: 12 };
  expect(intersects(frame, other)).toBe(true);
  expect(intersects(other, frame)).toBe(true);
  expect(union([frame, other])).toEqual({ left: -20, top: -4, right: 5, bottom: 12 });
});

test("a gap on either axis separates the rectangles", () => {
  expect(intersects(frame, { ...frame, left: 6, right: 7 })).toBe(false);
  expect(intersects(frame, { ...frame, top: -6, bottom: -5 })).toBe(false);
});

test("a point on a corner is visible and distinct from an empty collection", () => {
  expect(intersects(point, frame)).toBe(true);
  expect(union([point])).toEqual(point);
  expect(union([frame, point])).toEqual(frame);
  expect(union([])).toBeNull();
});
