export type Point = Readonly<{ x: number; y: number }>;
export type Size = Readonly<{ width: number; height: number }>;

// Edges are inclusive so a point or a line can still be visible.
export type Bounds = Readonly<{
  left: number;
  top: number;
  right: number;
  bottom: number;
}>;

export function intersects(a: Bounds, b: Bounds): boolean {
  return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
}

export function segmentBounds(a: Point, b: Point, padding = 0): Bounds {
  return {
    left: Math.min(a.x, b.x) - padding,
    right: Math.max(a.x, b.x) + padding,
    top: Math.min(a.y, b.y) - padding,
    bottom: Math.max(a.y, b.y) + padding,
  };
}

export function distanceSquared(a: Point, b: Point) {
  return (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
}

export function pointSegmentDistanceSquared(p: Point, a: Point, b: Point) {
  const length = distanceSquared(a, b);
  if (!length) return distanceSquared(a, p);
  const x = b.x - a.x,
    y = b.y - a.y;
  const t = Math.min(1, Math.max(0, ((p.x - a.x) * x + (p.y - a.y) * y) / length));
  return (p.x - a.x - t * x) ** 2 + (p.y - a.y - t * y) ** 2;
}

function side(a: Point, b: Point, p: Point) {
  return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
}

export function segmentDistanceSquared(a: Point, b: Point, c: Point, d: Point) {
  // A crossing can occur between samples with all four endpoints far apart.
  if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return 0;
  return Math.min(
    pointSegmentDistanceSquared(a, c, d),
    pointSegmentDistanceSquared(b, c, d),
    pointSegmentDistanceSquared(c, a, b),
    pointSegmentDistanceSquared(d, a, b),
  );
}

export function union(bounds: Iterable<Bounds>): Bounds | null {
  let result: Bounds | null = null;
  for (const next of bounds) {
    result =
      result === null
        ? next
        : {
            left: Math.min(result.left, next.left),
            top: Math.min(result.top, next.top),
            right: Math.max(result.right, next.right),
            bottom: Math.max(result.bottom, next.bottom),
          };
  }
  return result;
}
