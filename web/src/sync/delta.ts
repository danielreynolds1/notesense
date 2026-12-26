import type { PageDocument, StoredItem } from "../storage/document";
import type { Manifest as LocalBackground } from "../storage/editions";
import type { LayerPatch, Patch } from "./protocol";

export type LocalRef = readonly [id: string, revision: number];
export type Outline = PageDocument<LocalRef, LocalBackground>;

function equal(a: string[], b: string[]) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

// Item revisions are assigned by the local save transaction. Compare those
// cheap references instead of reading or hashing every stroke on every save.
export function difference(
  previous: Outline | null,
  next: Outline,
  read: (layer: string, ref: LocalRef) => StoredItem,
): Patch {
  const patch: Patch = { formatVersion: next.formatVersion, layers: [] };
  if (previous?.title !== next.title) patch.title = next.title;
  const layers = new Map(previous?.page.layers.map((layer) => [layer.id, layer]));
  const ids = next.page.layers.map((l) => l.id);
  if (!equal([...layers.keys()], ids)) patch.order = ids;
  for (const { id, name, visible, locked, items } of next.page.layers) {
    const old = layers.get(id);
    const change: LayerPatch = { id };
    if (!old || old.name !== name || old.visible !== visible || old.locked !== locked)
      change.info = { name, visible, locked };
    const base = new Map(old?.items);
    const order = items.map(([key]) => key);
    const keep = new Set(order);
    const removed = [...base.keys()].filter((key) => !keep.has(key));
    if (removed.length) change.remove = removed;
    const inserts: [number, string][] = [];
    const put: StoredItem[] = [];
    const surviving: string[] = [];
    items.forEach((ref, i) => {
      const [key, revision] = ref;
      if (base.get(key) !== revision) put.push(read(id, ref));
      if (!base.has(key)) inserts.push([i, key]);
      else surviving.push(key);
    });
    if (put.length) change.put = put;
    if (
      !old ||
      !equal(
        [...base.keys()].filter((key) => keep.has(key)),
        surviving,
      ) ||
      (inserts.length && JSON.stringify(inserts).length >= JSON.stringify(order).length)
    )
      change.order = order;
    else if (inserts.length) change.insert = inserts;
    if (Object.keys(change).length > 1) patch.layers.push(change);
  }
  return patch;
}
