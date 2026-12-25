import { distanceSquared, segmentBounds, intersects, type Bounds, type Point } from "./geometry";
import { pathWithin, type Stroke } from "./ink";

// Both distances are in CSS pixels at the zoom where the gesture began.
export const eraserRadius = 8;
const dragThreshold = 3;

function hits(stroke: Stroke, a: Point, b: Point, bounds: Bounds, radius: number) {
  if (!intersects(stroke.bounds, bounds)) return false;
  const limitSquared = (radius + stroke.brush.width / 2) ** 2;
  return pathWithin(stroke, a, b, limitSquared);
}

export function eraserPath(strokes: readonly Stroke[], start: Point, zoom: number) {
  const radius = eraserRadius / zoom;
  const initial = segmentBounds(start, start, radius);
  const front = strokes.findLast((stroke) => hits(stroke, start, start, initial, radius));
  const removed = new Set<string>(front ? [front.id] : []);
  let pending: Point[] | undefined = [];
  let tip = start;

  function sweep(next: Point) {
    const bounds = segmentBounds(tip, next, radius);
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
