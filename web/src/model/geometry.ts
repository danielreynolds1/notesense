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
