import { intersects, type Point, type Size } from "../model/geometry";
import {
  canEditLayer,
  canRemoveLayer,
  visibleLayers,
  type LayerPlacement,
  type NoteItem,
  type NoteLayer,
} from "../model/page";
import { hasArea, nextZoom, project, visibleRectangle, type Viewport } from "../model/viewport";
import type { EditorState } from "./reducer";

export type LayerRowData = Readonly<{
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  selected: boolean;
  canDelete: boolean;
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
      canDelete: canRemoveLayer(page, layer),
      moveUp: above && { targetId: above.id, side: "above" },
      moveDown: below && { targetId: below.id, side: "below" },
    };
  });
}

export function editTarget({ page, selectedLayerId }: EditorState): NoteLayer | undefined {
  return page.layers.find((layer) => layer.id === selectedLayerId && canEditLayer(layer));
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
}: Pick<EditorState, "page" | "view"> &
  Partial<Pick<EditorState, "text">>): readonly ProjectedLayer[] {
  if (!hasArea(view.size)) return [];
  // Keep empty layers in paint order so even the first preview has a place in the stack.
  return visibleLayers(page).map((layer) =>
    projectLayer(view, layer, text?.layerId === layer.id ? text.itemId : undefined),
  );
}
