import { union, type Bounds } from "./geometry";
import type { Stroke } from "./ink";
import { nextLayerName, validateLayerName } from "./layerNames";
import type { TextBox } from "./text";

export type NoteItem = Stroke | TextBox;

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

export type LayerPlacement = Readonly<{
  targetId: string;
  side: "above" | "below";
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

export function canEditLayer(layer: NoteLayer): boolean {
  return layer.visible && !layer.locked;
}

export function appendStroke(page: Page, layerId: string, stroke: Stroke): Page {
  return updateLayer(page, layerId, (layer) => {
    if (!canEditLayer(layer) || layer.items.some((item) => item.id === stroke.id)) return layer;
    return { ...layer, items: [...layer.items, stroke] };
  });
}

export function eraseStrokes(page: Page, layerId: string, ids: ReadonlySet<string>): Page {
  if (!ids.size) return page;
  return updateLayer(page, layerId, (layer) => {
    if (!canEditLayer(layer)) return layer;
    const items = layer.items.filter((item) => item.kind !== "stroke" || !ids.has(item.id));
    return items.length === layer.items.length ? layer : { ...layer, items };
  });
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

export function moveLayer(page: Page, id: string, { targetId, side }: LayerPlacement): Page {
  const from = page.layers.findIndex((layer) => layer.id === id);
  const source = page.layers[from];
  if (!source || id === targetId) return page;

  // Locate the gap after removing the source. Higher layers paint later.
  const layers = page.layers.toSpliced(from, 1);
  const target = layers.findIndex((layer) => layer.id === targetId);
  if (target < 0) return page;
  const to = side === "above" ? target + 1 : target;
  if (from === to) return page;
  layers.splice(to, 0, source);
  return { ...page, layers };
}

export function canRemoveLayer(page: Page, layer: NoteLayer): boolean {
  return page.layers.length > 1 && !layer.locked;
}

export function removeLayer(page: Page, id: string): Page {
  const index = page.layers.findIndex((layer) => layer.id === id);
  const layer = page.layers[index];
  if (!layer || !canRemoveLayer(page, layer)) return page;
  return { ...page, layers: page.layers.toSpliced(index, 1) };
}

export function visibleLayers(page: Page): readonly NoteLayer[] {
  return page.layers.filter((layer) => layer.visible);
}

export function visibleBounds(page: Page): Bounds | null {
  return union(visibleLayers(page).flatMap((layer) => layer.items.map((item) => item.bounds)));
}
