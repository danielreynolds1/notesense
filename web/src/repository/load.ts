import type { DisplayRevision, Illustration } from "../model/background";
import type { NoteItem, NoteLayer, Page } from "../model/page";
import { decodeItem, encodeItem } from "../storage/document";
import { validateDisplay } from "../storage/background";
import type { Client } from "./client";
import {
  RepositoryError,
  type PageView,
  type Revision,
  type Payloads,
  type Refresh,
} from "./protocol";

export type Loaded = { view: PageView; page: Page };
export const pagePath = (id: string) => "/pages/" + encodeURIComponent(id);
type Unchanged = { unchanged: true };

async function edition(
  client: Client,
  path: string,
  revision: Revision,
  signal: AbortSignal,
): Promise<DisplayRevision> {
  const base = path + "/revisions/" + encodeURIComponent(revision.id) + "/resources";
  const layout: unknown = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(
      await client.bytes(base, revision.layout, signal),
    ),
  );
  const assets: Illustration[] = [];
  for (const image of revision.images) {
    const { id, width, height } = image;
    assets.push({ id, width, height, bytes: await client.bytes(base, image, signal) });
  }
  validateDisplay(layout, assets);
  return { id: revision.id, source: { name: "Approved report" }, warnings: [], layout, assets };
}

export function equalItem(a: NoteItem, b: NoteItem) {
  return a === b || JSON.stringify(encodeItem(a)) === JSON.stringify(encodeItem(b));
}

// References are ordered within a layer. A refresh may omit the unchanged
// prefix or every reference for a layer whose version we already have.
async function fetchView(
  client: Client,
  id: string,
  signal: AbortSignal,
  known?: Loaded,
): Promise<Loaded> {
  const path = pagePath(id);
  const refresh: Refresh | undefined = known && {
    version: known.view.version,
    layers: known.view.layers.map((l) => [l.id, l.version]),
  };
  const view = await client.json<PageView | Unchanged>(
    path + (refresh ? "/refresh" : ""),
    refresh,
    signal,
  );
  if ("unchanged" in view && known) return known;
  if (!("id" in view) || view.id !== id || view.latest !== view.revisions.at(-1)?.id)
    throw new RepositoryError("unavailable");
  const revisions: DisplayRevision[] = [];
  for (const [i, ref] of view.revisions.entries()) {
    const previous = known?.view.revisions[i];
    const background = known?.page.background;
    const saved = background?.kind === "document" && background.revisions[i];
    if (previous && JSON.stringify(previous) !== JSON.stringify(ref))
      throw new RepositoryError("unavailable");
    revisions.push(saved || (await edition(client, path, ref, signal)));
  }
  const before = new Map(
    known?.view.layers.map((l, i) => [l.id, { ref: l, layer: known!.page.layers[i]! }]),
  );
  const missing: [string, string][] = [];
  const items = new Map<string, NoteItem>();
  for (const layer of view.layers) {
    const old = before.get(layer.id);
    if (layer.retain) {
      if (!old) throw new RepositoryError("unavailable");
      layer.items =
        layer.retain === "all"
          ? old.ref.items
          : [...old.ref.items.slice(0, layer.retain), ...layer.items];
      delete layer.retain;
    }
    const existing = new Map(
      old?.ref.items.map(([key, version], i) => [key, { version, item: old.layer.items[i]! }]),
    );
    for (const [key, version] of layer.items) {
      const local = existing.get(key);
      if (local?.version === version) items.set(key, local.item);
      else missing.push([layer.id, key]);
    }
  }
  for (let offset = 0; offset < missing.length; offset += 4096) {
    const chunk = missing.slice(offset, offset + 4096);
    const payloads = await client.json<Payloads>(
      path + "/items",
      { version: view.version, items: chunk },
      signal,
    );
    if (payloads.length !== chunk.length) throw new RepositoryError("unavailable");
    payloads.forEach(([layer, data], index) => {
      const [target, key] = chunk[index]!;
      if (layer !== target || key !== data.id) throw new RepositoryError("unavailable");
      items.set(key, decodeItem(data));
    });
  }
  const reader = client.session.author;
  const layers = view.layers.map((ref): NoteLayer => ({
    id: ref.id,
    name: ref.name,
    visible: true,
    locked: false,
    by: { author: ref.author, audience: ref.audience, mine: ref.author.id === reader.id },
    items: ref.items.map(([key]) => items.get(key)!),
  }));
  // Recheck access and generation when data spans multiple requests.
  if (missing.length || revisions.length !== known?.view.revisions.length) {
    const check = await client.json<PageView | Unchanged>(
      path + "?known=" + encodeURIComponent(view.version),
      undefined,
      signal,
    );
    if (!("unchanged" in check)) throw new RepositoryError("stale");
  }
  return { view, page: { id, reader, background: { kind: "document", revisions }, layers } };
}
export async function loadPage(client: Client, id: string, signal: AbortSignal, known?: Loaded) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await fetchView(client, id, signal, known);
    } catch (e) {
      if (!(e instanceof RepositoryError && e.code === "stale") || attempt >= 2) throw e;
      signal.throwIfAborted();
    }
  }
}
