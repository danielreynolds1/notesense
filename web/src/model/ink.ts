import type { Attachment } from "./background";
import {
  pointSegmentDistanceSquared,
  segmentDistanceSquared,
  type Bounds,
  type Point,
} from "./geometry";

export type Brush = Readonly<{
  tool: "pen" | "highlighter";
  colour: string;
  width: number;
  opacity: number;
}>;

export type StrokePoints = readonly [Point, ...Point[]];

export type Stroke = Readonly<{
  kind: "stroke";
  id: string;
  binding?: Attachment;
  brush: Brush;
  points: StrokePoints;
  bounds: Bounds;
}>;

// A round stroke is the set of points within half its width of the path.
// Picking and erasing include tangents. Enclosure excludes only true cuts.
export function pathWithin(
  stroke: Stroke,
  a: Point,
  b: Point,
  limitSquared: number,
  inclusive = true,
) {
  const { points } = stroke;
  if (points.length === 1) {
    const distance = pointSegmentDistanceSquared(points[0], a, b);
    return inclusive ? distance <= limitSquared : distance < limitSquared;
  }
  let previous = points[0];
  for (let index = 1; index < points.length; index++) {
    const point = points[index];
    if (!point) continue;
    const distance = segmentDistanceSquared(previous, point, a, b);
    if (inclusive ? distance <= limitSquared : distance < limitSquared) return true;
    previous = point;
  }
  return false;
}

export function createStroke(id: string, brush: Brush, points: StrokePoints): Stroke {
  const radius = brush.width / 2;
  let left = points[0].x;
  let right = left;
  let top = points[0].y;
  let bottom = top;
  for (const { x, y } of points) {
    left = Math.min(left, x);
    right = Math.max(right, x);
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  return {
    kind: "stroke",
    id,
    brush,
    points,
    bounds: {
      left: left - radius,
      right: right + radius,
      top: top - radius,
      bottom: bottom + radius,
    },
  };
}

function smooth(a: Point, b: Point, c: Point, zoom: number): Point {
  // Preserve turns of 90 degrees or more.
  if ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y) <= 0) return b;
  const dx = (a.x - b.x + (c.x - b.x)) / 4;
  const dy = (a.y - b.y + (c.y - b.y)) / 4;
  // Limit the correction to one screen pixel at the original scale.
  const divisor = Math.max(1, Math.hypot(dx, dy) * zoom);
  return { x: b.x + dx / divisor, y: b.y + dy / divisor };
}

// Only the current tip is provisional. Earlier points never get filtered twice.
export function strokePath(start: Point, zoom: number) {
  const interior: Point[] = [];
  let previous: Point | undefined;
  let tip = start;
  return {
    add(point: Point) {
      if (tip.x === point.x && tip.y === point.y) return;
      if (previous) interior.push(smooth(previous, tip, point, zoom));
      previous = tip;
      tip = point;
    },
    points(): StrokePoints {
      return previous ? [start, ...interior, tip] : [start];
    },
  };
}
