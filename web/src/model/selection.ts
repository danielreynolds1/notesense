import { intersects, segmentBounds, union, type Bounds, type Point } from "./geometry";
import { pathWithin } from "./ink";
import { canEditLayer, type NoteItem, type NoteLayer } from "./page";
import type { TextBox } from "./text";

export function containsPoint(box: Bounds, { x, y }: Point) {
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

export function textAt(layer: NoteLayer, point: Point) {
  if (!canEditLayer(layer)) return;
  return layer.items.findLast(
    (item): item is TextBox => item.kind === "text" && containsPoint(item.bounds, point),
  );
}

export function itemAt(layer: NoteLayer, point: Point) {
  if (!canEditLayer(layer)) return;
  return layer.items.findLast(
    (item) =>
      containsPoint(item.bounds, point) &&
      (item.kind === "text" || pathWithin(item, point, point, (item.brush.width / 2) ** 2)),
  );
}

export type Enclosure =
  | Readonly<{ kind: "rectangle"; bounds: Bounds }>
  | Readonly<{ kind: "lasso"; points: readonly Point[] }>;

function contains(outer: Bounds, inner: Bounds) {
  return (
    inner.left >= outer.left &&
    inner.right <= outer.right &&
    inner.top >= outer.top &&
    inner.bottom <= outer.bottom
  );
}

type Edge = { a: Point; b: Point; bounds: Bounds };

// Sort endpoints along each supporting line. Paired intervals are precisely the
// spans traversed an odd number of times, even if a retrace had extra samples.
function boundary(points: readonly Point[]): Edge[] {
  const lines = new Map<string, { axis: "x" | "y"; ends: Point[] }>();
  let from = points.at(-1);
  if (!from || points.length < 3) return [];
  for (const to of points) {
    const a = from;
    from = to;
    if (a.x === to.x && a.y === to.y) continue;
    const axis = Math.abs(to.x - a.x) >= Math.abs(to.y - a.y) ? "x" : "y";
    const other = axis === "x" ? "y" : "x";
    const low = a[axis] < to[axis] ? a : to;
    const slope = (to[other] - a[other]) / (to[axis] - a[axis]);
    const key = axis + slope + "," + (low[other] - slope * low[axis]);
    const line = lines.get(key);
    if (line) line.ends.push(a, to);
    else lines.set(key, { axis, ends: [a, to] });
  }
  const edges: Edge[] = [];
  for (const { axis, ends } of lines.values()) {
    if (ends.length > 2) ends.sort((a, b) => a[axis] - b[axis]);
    for (let index = 0; index < ends.length; index += 2) {
      const a = ends[index],
        b = ends[index + 1];
      if (a && b && a[axis] !== b[axis]) edges.push({ a, b, bounds: segmentBounds(a, b) });
    }
  }
  return edges;
}

function inside(edges: readonly Edge[], { x, y }: Point) {
  let odd = false;
  for (const { a, b } of edges) {
    if (a.y > y !== b.y > y && x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)) odd = !odd;
  }
  return odd;
}

// Clip against the open rectangle. A corner touch or a shared edge is allowed.
function cutsBox({ a, b, bounds }: Edge, box: Bounds) {
  if (
    bounds.left >= box.right ||
    bounds.right <= box.left ||
    bounds.top >= box.bottom ||
    bounds.bottom <= box.top
  )
    return false;
  if (a.x === b.x || a.y === b.y) return true;
  const left = (box.left - a.x) / (b.x - a.x),
    right = (box.right - a.x) / (b.x - a.x);
  const top = (box.top - a.y) / (b.y - a.y),
    bottom = (box.bottom - a.y) / (b.y - a.y);
  const enter = Math.max(0, Math.min(left, right), Math.min(top, bottom));
  const leave = Math.min(1, Math.max(left, right), Math.max(top, bottom));
  return enter < leave;
}

function fullyInside(item: NoteItem, edges: readonly Edge[]) {
  const { bounds } = item;
  if (item.kind === "text") {
    const centre = { x: (bounds.left + bounds.right) / 2, y: (bounds.top + bounds.bottom) / 2 };
    return inside(edges, centre) && !edges.some((edge) => cutsBox(edge, bounds));
  }
  if (!inside(edges, item.points[0])) return false;
  const radiusSquared = (item.brush.width / 2) ** 2;
  return !edges.some(
    (edge) =>
      intersects(bounds, edge.bounds) && pathWithin(item, edge.a, edge.b, radiusSquared, false),
  );
}

export function enclosedIds(layer: NoteLayer, shape: Enclosure): ReadonlySet<string> {
  const ids = new Set<string>();
  if (!canEditLayer(layer)) return ids;
  const edges = shape.kind === "lasso" ? boundary(shape.points) : null;
  const bounds =
    shape.kind === "rectangle" ? shape.bounds : union(edges?.map((edge) => edge.bounds) ?? []);
  if (!bounds || bounds.left >= bounds.right || bounds.top >= bounds.bottom) return ids;
  for (const item of layer.items) {
    if (contains(bounds, item.bounds) && (!edges || fullyInside(item, edges))) ids.add(item.id);
  }
  return ids;
}

export function selectionPath(
  layer: NoteLayer,
  start: Point,
  mode: Enclosure["kind"],
  hit: NoteItem | undefined,
) {
  const points = [start];
  let tip = start;
  let preview: { ids: ReadonlySet<string>; outline: Enclosure | null } | undefined;
  return {
    add(point: Point) {
      if (hit || (tip.x === point.x && tip.y === point.y)) return;
      preview = undefined;
      tip = point;
      if (mode === "lasso") points.push(point);
    },
    snapshot(): { ids: ReadonlySet<string>; outline: Enclosure | null } {
      if (hit) return { ids: new Set([hit.id]), outline: null };
      // A release at the last preview point can reuse the exact enclosure test.
      if (preview) return preview;
      const outline: Enclosure =
        mode === "rectangle"
          ? { kind: "rectangle", bounds: segmentBounds(start, tip) }
          : { kind: "lasso", points: points.slice() };
      preview = { ids: enclosedIds(layer, outline), outline };
      return preview;
    },
  };
}
