import type { Bounds, Point, Size } from "./geometry";

export type Viewport = Readonly<{
  centre: Point;
  zoom: number;
  size: Size;
}>;

export type ZoomDirection = "in" | "out";

const zoomLevels = [0.1, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 6, 8];

export function createViewport(size: Size = { width: 0, height: 0 }): Viewport {
  return { centre: { x: 0, y: 0 }, zoom: 1, size };
}

export function reset(view: Viewport): Viewport {
  if (view.centre.x === 0 && view.centre.y === 0 && view.zoom === 1) return view;
  return createViewport(view.size);
}

// Screen coordinates start at the top-left corner of the page surface.
export function project(view: Viewport, page: Point): Point {
  return {
    x: view.size.width / 2 + (page.x - view.centre.x) * view.zoom,
    y: view.size.height / 2 + (page.y - view.centre.y) * view.zoom,
  };
}

export function unproject(view: Viewport, screen: Point): Point {
  return {
    x: view.centre.x + (screen.x - view.size.width / 2) / view.zoom,
    y: view.centre.y + (screen.y - view.size.height / 2) / view.zoom,
  };
}

// Use the original pointer-down view for the whole drag, even across re-renders.
export function pan(view: Viewport, displacement: Point, start = view): Viewport {
  const x = start.centre.x - displacement.x / start.zoom;
  const y = start.centre.y - displacement.y / start.zoom;
  if (x === view.centre.x && y === view.centre.y) return view;
  return { ...view, centre: { x, y } };
}

export function nextZoom(zoom: number, direction: ZoomDirection): number | undefined {
  return direction === "in"
    ? zoomLevels.find((level) => level > zoom)
    : zoomLevels.findLast((level) => level < zoom);
}

export function zoom(view: Viewport, direction: ZoomDirection, anchor?: Point): Viewport {
  const level = nextZoom(view.zoom, direction);
  if (level === undefined) return view;
  if (!anchor) return { ...view, zoom: level };

  // Keep the same page point beneath a surface-local cursor at the new scale.
  const point = unproject(view, anchor);
  const centre = {
    x: point.x - (anchor.x - view.size.width / 2) / level,
    y: point.y - (anchor.y - view.size.height / 2) / level,
  };
  return { ...view, zoom: level, centre };
}

export function resize(view: Viewport, size: Size): Viewport {
  if (view.size.width === size.width && view.size.height === size.height) return view;
  return { ...view, size };
}

export function visibleRectangle(view: Viewport): Bounds {
  const start = unproject(view, { x: 0, y: 0 });
  const end = unproject(view, { x: view.size.width, y: view.size.height });
  return { left: start.x, top: start.y, right: end.x, bottom: end.y };
}

export function hasArea(size: Size): boolean {
  return size.width > 0 && size.height > 0;
}

function edgeInset({ width, height }: Size) {
  return Math.min(24, width / 4, height / 4);
}

// Width determines scale even if the worksheet continues far below the fold.
export function findDocument(view: Viewport, bounds: Bounds): Viewport {
  if (!hasArea(view.size)) return view;
  const { width, height } = view.size;
  const inset = edgeInset(view.size);
  const zoom = (width - 2 * inset) / (bounds.right - bounds.left);
  const x = bounds.left / 2 + bounds.right / 2;
  const y = bounds.top + (height / 2 - inset) / zoom;
  if (view.centre.x === x && view.centre.y === y && view.zoom === zoom) return view;
  return { centre: { x, y }, zoom, size: view.size };
}

export function fit(view: Viewport, bounds: Bounds | null): Viewport {
  if (!bounds) return reset(view);
  if (!hasArea(view.size)) return view;

  const { width, height } = view.size;
  const inset = edgeInset(view.size);
  const spanX = bounds.right - bounds.left;
  const spanY = bounds.bottom - bounds.top;
  // A line only constrains one axis. A single point keeps its natural scale.
  const scale = Math.min(
    spanX > 0 ? (width - 2 * inset) / spanX : Infinity,
    spanY > 0 ? (height - 2 * inset) / spanY : Infinity,
  );
  const zoom = Number.isFinite(scale) && scale > 0 ? scale : 1;
  const x = bounds.left / 2 + bounds.right / 2;
  const y = bounds.top / 2 + bounds.bottom / 2;
  if (view.centre.x === x && view.centre.y === y && view.zoom === zoom) return view;
  return { centre: { x, y }, zoom, size: view.size };
}
