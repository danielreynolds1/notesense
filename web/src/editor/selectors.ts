import { intersects, type Point, type Size } from "../model/geometry";
import {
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
  return page.layers.find(
    (layer) => layer.id === selectedLayerId && layer.visible && !layer.locked,
  );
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
  layerId: string;
  item: NoteItem;
  position: Point;
  size: Size;
}>;

export function projectedItems({ page, view }: EditorState): readonly ProjectedItem[] {
  if (!hasArea(view.size)) return [];
  const frame = visibleRectangle(view);
  const result: ProjectedItem[] = [];
  for (const layer of visibleLayers(page)) {
    for (const item of layer.items) {
      const { bounds } = item;
      if (!intersects(frame, bounds)) continue;
      result.push({
        layerId: layer.id,
        item,
        position: project(view, { x: bounds.left, y: bounds.top }),
        size: {
          width: (bounds.right - bounds.left) * view.zoom,
          height: (bounds.bottom - bounds.top) * view.zoom,
        },
      });
    }
  }
  return result;
}
