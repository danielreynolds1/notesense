import type { Background, DocumentRevision } from "./background";
import { union, type Bounds } from "./geometry";
import type { Stroke } from "./ink";
import { nextLayerName, validateLayerName } from "./layerNames";
import type { TextBox } from "./text";

import type { Audience, Author } from "../repository/protocol";

export type Attribution = Readonly<{ author: Author; audience: Audience; mine: boolean }>;
export type NoteItem = Stroke | TextBox;

export type NoteLayer = Readonly<{
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  items: readonly NoteItem[];
  by?: Attribution;
}>;

export type Page = Readonly<{
  id: string;
  background: Background;
  reader?: Author;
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

export function createPage(pageId: string, firstLayerId: string, first?: DocumentRevision): Page {
  return {
    id: pageId,
    background: first ? { kind: "document", revisions: [first] } : { kind: "white" },
    layers: [emptyLayer(firstLayerId, [])],
  };
}

export function appendRevision(page: Page, revision: DocumentRevision): Page {
  const { background } = page;
  if (
    page.reader ||
    background.kind === "white" ||
    !revision.id.trim() ||
    background.revisions.some((existing) => existing.id === revision.id)
  )
    return page;
  return {
    ...page,
    background: { kind: "document", revisions: [...background.revisions, revision] },
  };
}

export function ownLayers(page: Page) {
  return page.reader ? page.layers.filter((l) => l.by?.author.id === page.reader?.id) : page.layers;
}
export function appendLayer(page: Page, id: string) {
  return addLayer(page, id);
}

export function addLayer(page: Page, id: string, audience?: Audience): Page {
  if (page.layers.some((layer) => layer.id === id)) return page;
  const layer = emptyLayer(id, ownLayers(page));
  if (page.reader) {
    if (!audience || !id.startsWith(page.reader.id + "_")) return page;
    return {
      ...page,
      layers: [...page.layers, { ...layer, by: { author: page.reader, audience, mine: true } }],
    };
  }
  return { ...page, layers: [...page.layers, layer] };
}

export function restoreLayer(page: Page, layer: NoteLayer, index: number): Page {
  if (
    index < 0 ||
    index > page.layers.length ||
    page.layers.some((other) => other.id === layer.id) ||
    (page.reader && layer.by?.author.id !== page.reader.id) ||
    !validateLayerName(ownLayers(page), layer.id, layer.name).valid
  )
    return page;
  return { ...page, layers: page.layers.toSpliced(index, 0, layer) };
}

export function updateLayer(page: Page, id: string, update: (layer: NoteLayer) => NoteLayer): Page {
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
  return layer.by?.mine !== false && layer.visible && !layer.locked;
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
    if (
      page.reader &&
      (!canEditLayer(layer) || layer.by?.author.id !== page.reader.id || draft.trim().length > 512)
    )
      return layer;
    const result = validateLayerName(ownLayers(page), id, draft);
    if (!result.valid || result.name === layer.name) return layer;
    return { ...layer, name: result.name };
  });
}

export function moveLayer(page: Page, id: string, { targetId, side }: LayerPlacement): Page {
  const target = page.layers.findIndex((layer) => layer.id === targetId);
  if (id === targetId || target < 0) return page;
  const from = page.layers.findIndex((layer) => layer.id === id);
  // Locate the gap after removing the source. Higher layers paint later.
  const gap = side === "above" ? target + 1 : target;
  return moveLayerTo(page, id, from < target ? gap - 1 : gap);
}

export function moveLayerTo(page: Page, id: string, to: number): Page {
  const from = page.layers.findIndex((layer) => layer.id === id);
  const source = page.layers[from];
  if (!source || from === to || to < 0 || to >= page.layers.length) return page;
  const layers = page.layers.toSpliced(from, 1);
  layers.splice(to, 0, source);
  return { ...page, layers };
}

export function canRemoveLayer(page: Page, layer: NoteLayer): boolean {
  return page.reader
    ? layer.by?.author.id === page.reader.id && canEditLayer(layer)
    : page.layers.length > 1 && !layer.locked;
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
