import { intersects, type Point, type Size } from "../model/geometry";
import {
  canEditLayer,
  canRemoveLayer,
  visibleLayers,
  type LayerPlacement,
  type NoteItem,
  type NoteLayer,
  type Page,
} from "../model/page";
import { frame, type Frame } from "../model/placement";
import { hasArea, nextZoom, project, visibleRectangle, type Viewport } from "../model/viewport";
import type { EditorState } from "./reducer";

export type LayerRowData = Readonly<{
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  selected: boolean;
  canDelete: boolean;
  by?: NonNullable<NoteLayer["by"]>;
  moveUp: LayerPlacement | undefined;
  moveDown: LayerPlacement | undefined;
}>;

export function layerRows({ page, selectedLayerId }: EditorState): readonly LayerRowData[] {
  return page.layers.toReversed().map((layer, index, rows) => {
    const { id, name, visible, locked } = layer;
    const above = rows[index - 1];
    const below = rows[index + 1];
    return {
      id,
      name,
      visible,
      locked,
      selected: id === selectedLayerId,
      ...(layer.by && { by: layer.by }),
      canDelete: canRemoveLayer(page, layer),
      moveUp: above && { targetId: above.id, side: "above" },
      moveDown: below && { targetId: below.id, side: "below" },
    };
  });
}

export function editTarget({ page, selectedLayerId }: EditorState): NoteLayer | undefined {
  return page.layers.find((layer) => layer.id === selectedLayerId && canEditLayer(layer));
}

type Display = { layer: NoteLayer; missing: NoteItem[] };
const layers = new WeakMap<Frame, WeakMap<NoteLayer, Display>>();
// History and saves keep the original items. Hits, overlays, clipping and Fit
// all use this one translated layer, even after a pan or visibility change.
function display(layer: NoteLayer, view: Frame | undefined): Display {
  if (!view) return { layer, missing: [] };
  let cache = layers.get(view);
  if (!cache) {
    cache = new WeakMap();
    layers.set(view, cache);
  }
  const existing = cache.get(layer);
  if (existing) return existing;
  const missing: NoteItem[] = [];
  let changed = false;
  const items = layer.items.map((item) => {
    if (!item.binding) return item;
    const placed = view.resolve(item);
    if (placed.missing) missing.push(placed.item);
    if (placed.item !== item) changed = true;
    return placed.item;
  });
  const result = { layer: changed ? { ...layer, items } : layer, missing };
  cache.set(layer, result);
  return result;
}

type DisplayState = { page: Page; revisionId?: string | null };
export function displayTarget(state: EditorState) {
  const target = editTarget(state);
  return target && display(target, frame(state.page.background, state.revisionId)).layer;
}

export function displayedPage({ page, revisionId }: DisplayState): Page {
  const view = frame(page.background, revisionId);
  if (!view) return page;
  return {
    ...page,
    layers: page.layers.map((layer) => (layer.visible ? display(layer, view).layer : layer)),
  };
}

export function missingAnchors({ page, revisionId }: DisplayState) {
  const view = frame(page.background, revisionId);
  return view
    ? visibleLayers(page).flatMap((layer) =>
        display(layer, view).missing.map((item) => ({ layer, item })),
      )
    : [];
}

export function navigationReadout(view: Viewport) {
  const percentage = view.zoom * 100;
  return {
    x: Math.round(view.centre.x),
    y: Math.round(view.centre.y),
    percentage: percentage < 1 ? Number(percentage.toPrecision(2)) : Math.round(percentage),
    canZoomIn: nextZoom(view.zoom, "in") !== undefined,
    canZoomOut: nextZoom(view.zoom, "out") !== undefined,
  };
}

export type ProjectedItem = Readonly<{
  item: NoteItem;
  position: Point;
  size: Size;
}>;

export type ProjectedLayer = Readonly<{ id: string; items: readonly ProjectedItem[] }>;

export function projectItem(view: Viewport, item: NoteItem): ProjectedItem {
  const { bounds } = item;
  return {
    item,
    position: project(view, { x: bounds.left, y: bounds.top }),
    size: {
      width: (bounds.right - bounds.left) * view.zoom,
      height: (bounds.bottom - bounds.top) * view.zoom,
    },
  };
}

// Project replacements in the original item sequence, before culling. An item
// that began outside the viewport can come into view during a group drag.
export function projectLayer(
  view: Viewport,
  layer: NoteLayer,
  pinned?: string,
  replacements?: ReadonlyMap<string, NoteItem>,
): ProjectedLayer {
  const frame = visibleRectangle(view);
  const items: ProjectedItem[] = [];
  for (const original of layer.items) {
    const item = replacements?.get(original.id) ?? original;
    if (item.id === pinned || intersects(frame, item.bounds)) items.push(projectItem(view, item));
  }
  return { id: layer.id, items };
}

export function projectedLayers({
  page,
  view,
  text,
  revisionId,
}: Pick<EditorState, "page" | "view"> &
  Partial<Pick<EditorState, "text" | "revisionId">>): readonly ProjectedLayer[] {
  if (!hasArea(view.size)) return [];
  // Keep empty layers in paint order so even the first preview has a place in the stack.
  const active = frame(page.background, revisionId);
  return visibleLayers(page).map((layer) =>
    projectLayer(
      view,
      display(layer, active).layer,
      text?.layerId === layer.id ? text.itemId : undefined,
    ),
  );
}
