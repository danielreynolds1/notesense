import { union, type Bounds } from "./geometry";
import { nextLayerName, validateLayerName } from "./layerNames";

export type NoteItem = Readonly<{
  id: string;
  bounds: Bounds;
}>;

export type NoteLayer = Readonly<{
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  items: readonly NoteItem[];
}>;

export type Page = Readonly<{
  id: string;
  background: Readonly<{ kind: "white" }>;
  // Back to front, excluding the permanent background.
  layers: readonly NoteLayer[];
}>;

function emptyLayer(id: string, layers: readonly NoteLayer[]): NoteLayer {
  return { id, name: nextLayerName(layers), visible: true, locked: false, items: [] };
}

export function createPage(pageId: string, firstLayerId: string): Page {
  return {
    id: pageId,
    background: { kind: "white" },
    layers: [emptyLayer(firstLayerId, [])],
  };
}

export function appendLayer(page: Page, id: string): Page {
  if (page.layers.some((layer) => layer.id === id)) return page;
  return { ...page, layers: [...page.layers, emptyLayer(id, page.layers)] };
}

function updateLayer(page: Page, id: string, update: (layer: NoteLayer) => NoteLayer): Page {
  const index = page.layers.findIndex((layer) => layer.id === id);
  const layer = page.layers[index];
  if (!layer) return page;
  const next = update(layer);
  return next === layer ? page : { ...page, layers: page.layers.with(index, next) };
}

export function toggleLayer(page: Page, id: string): Page {
  return updateLayer(page, id, (layer) => ({ ...layer, visible: !layer.visible }));
}

export function setLayerLocked(page: Page, id: string, locked: boolean): Page {
  return updateLayer(page, id, (layer) => (locked === layer.locked ? layer : { ...layer, locked }));
}

export function renameLayer(page: Page, id: string, draft: string): Page {
  return updateLayer(page, id, (layer) => {
    const result = validateLayerName(page.layers, id, draft);
    if (!result.valid || result.name === layer.name) return layer;
    return { ...layer, name: result.name };
  });
}

export function visibleLayers(page: Page): readonly NoteLayer[] {
  return page.layers.filter((layer) => layer.visible);
}

export function visibleBounds(page: Page): Bounds | null {
  return union(visibleLayers(page).flatMap((layer) => layer.items.map((item) => item.bounds)));
}
