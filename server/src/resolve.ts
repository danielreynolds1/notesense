import type { Bounds } from "../../web/src/model/geometry";
import { validateLayerName } from "../../web/src/model/layerNames";
import { decodeItem, encodeItem } from "../../web/src/storage/document";
import { validatePlacement } from "../../web/src/storage/background";
import { collection, fields, identifier } from "../../web/src/storage/validation";
import type {
  ItemRef,
  Manifest,
  Patch,
  Payloads,
  LayerPatch,
  LayerInfo,
} from "../../web/src/sync/protocol";
import { ensure, validate } from "./contract";

type Layer = Manifest["page"]["layers"][number];
type Region = (edition: string, key: string) => Bounds | undefined;

function ids(list: unknown) {
  const values = collection(list).map(identifier);
  ensure(new Set(values).size === values.length);
  return values;
}

function orderItems(old: Layer | undefined, patch: LayerPatch, items: Map<string, ItemRef>) {
  ensure(!(patch.insert && patch.order));
  if (patch.order !== undefined) return ids(patch.order);
  const order = old?.items.map(([id]) => id).filter((id) => items.has(id)) ?? [];
  if (patch.insert === undefined) return order;
  let last = -1;
  const existing = new Set(order);
  for (const pair of collection(patch.insert)) {
    const [at, id] = collection(pair);
    ensure(
      Array.isArray(pair) &&
        pair.length === 2 &&
        typeof at === "number" &&
        Number.isInteger(at) &&
        at > last &&
        at <= order.length,
    );
    const key = identifier(id);
    ensure(!existing.has(key));
    existing.add(key);
    order.splice(at, 0, key);
    last = at;
  }
  return order;
}

function update(
  old: Layer | undefined,
  change: LayerPatch,
  mutation: string,
  changed: Payloads,
  region: Region,
): Layer {
  const { id } = change;
  let info: LayerInfo;
  if (change.info !== undefined) {
    fields(change.info, ["name", "visible", "locked"]);
    const { name, visible, locked } = change.info;
    ensure(typeof visible === "boolean" && typeof locked === "boolean");
    info = { name: identifier(name), visible, locked };
  } else {
    ensure(old);
    info = { name: old.name, visible: old.visible, locked: old.locked };
  }
  const items = new Map(old?.items.map((ref) => [ref[0], ref]));
  const touched = new Set<string>();
  if (change.remove !== undefined)
    for (const key of ids(change.remove)) {
      ensure(items.delete(key));
      touched.add(key);
    }
  if (change.put !== undefined)
    for (const raw of collection(change.put)) {
      const item = decodeItem(raw);
      ensure(!touched.has(item.id));
      if (item.binding) {
        const rect = region(item.binding.reference, item.binding.key);
        ensure(rect);
        validatePlacement(item, rect);
      }
      touched.add(item.id);
      items.set(item.id, [item.id, mutation]);
      changed.push([id, encodeItem(item)]);
    }
  const order = orderItems(old, change, items);
  ensure(order.length === items.size);
  return {
    id,
    ...info,
    items: order.map((key) => {
      const ref = items.get(key);
      ensure(ref);
      return ref;
    }),
  };
}

// Existing references are reachable only from the exact conditional base.
// A client can supply new item values, never substitute a stored item key.
export function resolvePatch(
  page: string,
  mutation: string,
  base: Manifest | null,
  patch: Patch,
  region: Region,
) {
  return validate(() => {
    ensure(!base || (base.page.id === page && base.formatVersion === patch.formatVersion));
    const title = identifier(patch.title === undefined ? base?.title : patch.title);
    const background = [...(base?.page.background ?? []), ...(patch.append ?? [])];
    ensure((patch.formatVersion === 2) === !!background.length);
    ids(background.map((e) => e.id));
    const source = new Map(base?.page.layers.map((l) => [l.id, l]));
    const changed: Payloads = [];
    const patches = new Map<string, LayerPatch>();
    for (const change of patch.layers) {
      fields(change, ["id"], ["info", "remove", "put", "insert", "order"]);
      const id = identifier(change.id);
      ensure(!patches.has(id));
      patches.set(id, change);
    }
    const order = patch.order === undefined ? [...source.keys()] : ids(patch.order);
    const layers: Layer[] = [];
    for (const id of order) {
      const old = source.get(id);
      const change = patches.get(id);
      const layer = change
        ? update(old, change, mutation, changed, (edition, key) =>
            background.some((e) => e.id === edition) ? region(edition, key) : undefined,
          )
        : old;
      ensure(layer && validateLayerName(layers, id, layer.name).valid);
      layers.push(layer);
      patches.delete(id);
    }
    ensure(layers.length && !patches.size);
    const manifest: Manifest = {
      formatVersion: patch.formatVersion,
      title,
      page: { id: page, background, layers },
    };
    return { manifest, changed };
  });
}
