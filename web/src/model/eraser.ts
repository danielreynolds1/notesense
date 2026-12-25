import { intersects, type Bounds, type Point } from "./geometry";
import type { Stroke } from "./ink";

// Both distances are in CSS pixels at the zoom where the gesture began.
export const eraserRadius = 8;
const dragThreshold = 3;

function distanceSquared(a: Point, b: Point) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

function nearSegment(point: Point, a: Point, b: Point, limitSquared: number) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSquared = dx * dx + dy * dy;
  if (!lengthSquared) return distanceSquared(point, a) <= limitSquared;
  const along = ((point.x - a.x) * dx + (point.y - a.y) * dy) / lengthSquared;
  const t = Math.max(0, Math.min(1, along));
  return (point.x - a.x - t * dx) ** 2 + (point.y - a.y - t * dy) ** 2 <= limitSquared;
}

function side(a: Point, b: Point, p: Point) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

function touches(a: Point, b: Point, c: Point, d: Point, limitSquared: number) {
  // A fast sweep can cross the middle of a long stroke with all four endpoints far away.
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  // Otherwise the closest pair includes an endpoint. This also covers parallel segments.
  return (
    nearSegment(a, c, d, limitSquared) ||
    nearSegment(b, c, d, limitSquared) ||
    nearSegment(c, a, b, limitSquared) ||
    nearSegment(d, a, b, limitSquared)
  );
}

function sweepBounds(a: Point, b: Point, radius: number): Bounds {
  return {
    left: Math.min(a.x, b.x) - radius,
    top: Math.min(a.y, b.y) - radius,
    right: Math.max(a.x, b.x) + radius,
    bottom: Math.max(a.y, b.y) + radius,
  };
}

function hits(stroke: Stroke, a: Point, b: Point, bounds: Bounds, radius: number) {
  if (!intersects(stroke.bounds, bounds)) return false;
  const limitSquared = (radius + stroke.brush.width / 2) ** 2;
  if (stroke.points.length === 1) return nearSegment(stroke.points[0], a, b, limitSquared);
  let from: Point | undefined;
  for (const to of stroke.points) {
    if (from && touches(a, b, from, to, limitSquared)) return true;
    from = to;
  }
  return false;
}

export function eraserPath(strokes: readonly Stroke[], start: Point, zoom: number) {
  const radius = eraserRadius / zoom;
  const initial = sweepBounds(start, start, radius);
  const front = strokes.findLast((stroke) => hits(stroke, start, start, initial, radius));
  const removed = new Set<string>(front ? [front.id] : []);
  let pending: Point[] | undefined = [];
  let tip = start;

  function sweep(next: Point) {
    const bounds = sweepBounds(tip, next, radius);
    for (const stroke of strokes) {
      if (!removed.has(stroke.id) && hits(stroke, tip, next, bounds, radius))
        removed.add(stroke.id);
    }
    tip = next;
  }

  return {
    add(point: Point) {
      const last = pending?.at(-1) ?? tip;
      if (last.x === point.x && last.y === point.y) return;
      if (!pending) return sweep(point);
      // A tap stays on its original hit through small tremors. When it becomes a drag,
      // replay the buffered movement against the original layer, including stacked hits.
      pending.push(point);
      if (distanceSquared(start, point) <= (dragThreshold / zoom) ** 2) return;
      for (const sample of pending) sweep(sample);
      pending = undefined;
    },
    ids(): ReadonlySet<string> {
      return new Set(removed);
    },
  };
}
