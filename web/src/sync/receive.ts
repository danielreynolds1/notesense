import type { DocumentRevision } from "../model/background";
import { updateLayer, type NoteItem } from "../model/page";
import { requireCurrent } from "../storage/catalogue";
import { request } from "../storage/database";
import { encodeItem, type NamedPage } from "../storage/document";
import { editions } from "../storage/editions";
import { savePage, type Snapshot } from "../storage/pages";
import { identifier, supported, valid } from "../storage/validation";
import type { Client } from "./client";
import { checksum, files, materialise, unpack } from "./content";
import { checkChange } from "./pull";
import { baseKey, pending, type Base } from "./queue";
import type { Change, Edition, Head, Manifest, Payloads, RemotePage } from "./protocol";

export type Download = { head: Head; manifest: Manifest; named: NamedPage };
export type Basis = { base: Base; snapshot: Snapshot };

const path = (id: string) => "/pages/" + encodeURIComponent(id);
export function headOf(client: Client, id: string, version?: string) {
  return client
    .request<Head>(path(id) + "/head" + (version ? "?version=" + encodeURIComponent(version) : ""))
    .then((head) => {
      checkChange(head);
      valid(head.id === id && head.expiresAt === null && (!version || head.version === version));
      return head;
    });
}

async function getEdition(client: Client, head: Head, edition: Edition, old?: DocumentRevision) {
  const data = new Map<string, Uint8Array>();
  for (const [kind, ref] of files(edition)) {
    valid(
      !data.has(ref.id) &&
        /^[a-zA-Z0-9_-]{1,256}$/.test(ref.id) &&
        ref.bytes > 0 &&
        Number.isSafeInteger(ref.bytes),
    );
    const bytes = old
      ? kind === "source"
        ? old.source.bytes
        : kind === "layout"
          ? new TextEncoder().encode(JSON.stringify(old.layout))
          : old.assets.find(
              (asset) => asset.id === edition.assets.find((value) => value.file === ref)?.id,
            )?.bytes
      : await client.request<Uint8Array>(
          path(head.id) +
            "/objects/" +
            encodeURIComponent(ref.id) +
            "?version=" +
            encodeURIComponent(head.version),
          { binary: true },
        );
    valid(bytes && bytes.length === ref.bytes && (await checksum(bytes)) === ref.digest);
    data.set(ref.id, bytes);
  }
  return old ?? unpack(edition, (ref) => data.get(ref.id)!);
}

// Reuse a payload only at its exact server mutation and layer. Matching item
// IDs alone would incorrectly reuse moved ink or the earlier text of a box.
function reusable(basis: Basis | undefined) {
  const items = new Map<string, NoteItem>();
  if (basis) {
    const { base, snapshot } = basis;
    requireCurrent(
      base.writeId === snapshot.entry.writeId &&
        base.revision === snapshot.revision &&
        !snapshot.recovery,
    );
    for (const [index, layer] of base.remote.page.layers.entries()) {
      const saved = snapshot.page.layers[index];
      valid(saved?.id === layer.id);
      layer.items.forEach(([id, mutation], position) => {
        const item = saved.items[position];
        valid(item?.id === id);
        items.set(JSON.stringify([layer.id, id, mutation]), item);
      });
    }
  }
  return items;
}

export async function download(client: Client, expected: Head, basis?: Basis): Promise<Download> {
  const { id, version } = expected;
  const root = path(id);
  const { manifest, head, items } = await client.request<RemotePage>(
    root + "?version=" + encodeURIComponent(version) + (basis ? "&manifest=1" : ""),
  );
  checkChange(head);
  valid(
    head.id === id &&
      head.version === version &&
      head.expiresAt === null &&
      head.generation === expected.generation &&
      manifest.page.id === id &&
      head.title === manifest.title &&
      head.title === expected.title,
  );
  supported(manifest.formatVersion === 1 || manifest.formatVersion === 2);
  const previous = reusable(basis);
  const missing: [string, string][] = [];
  const kept = new Map<string, NoteItem>();
  for (const layer of manifest.page.layers)
    for (const ref of layer.items) {
      valid(Array.isArray(ref) && ref.length === 2);
      const [key, mutation] = ref;
      identifier(key);
      identifier(mutation);
      if (!basis) continue;
      const saved = previous.get(JSON.stringify([layer.id, key, mutation]));
      if (saved) {
        items.push([layer.id, encodeItem(saved)]);
        kept.set(JSON.stringify([layer.id, key]), saved);
      } else missing.push([layer.id, key]);
    }
  for (let i = 0; i < missing.length; i += 4096) {
    const values = await client.request<Payloads>(root + "/items", {
      method: "POST",
      json: { version, items: missing.slice(i, i + 4096) },
    });
    items.push(...values);
  }
  const prior = basis ? editions(basis.snapshot.page.background) : [];
  valid(prior.length <= manifest.page.background.length);
  const revisions: DocumentRevision[] = [];
  for (const [i, edition] of manifest.page.background.entries()) {
    if (prior[i])
      valid(JSON.stringify(edition) === JSON.stringify(basis!.base.remote.page.background[i]));
    revisions.push(await getEdition(client, head, edition, prior[i]));
  }
  const named = materialise(manifest, items, revisions);
  let page = named.page;
  if (kept.size) {
    for (const layer of named.page.layers) {
      const ordered = layer.items.map(
        (item) => kept.get(JSON.stringify([layer.id, item.id])) ?? item,
      );
      page = updateLayer(page, layer.id, (l) => ({ ...l, items: ordered }));
    }
  }
  // Even a fully checked response is obsolete if a newer head was published
  // while we were obtaining the remaining objects.
  await headOf(client, id, version);
  return { head, manifest, named: { ...named, page } };
}

export async function install(
  db: IDBDatabase,
  value: Download,
  base: Snapshot | null,
  token: string,
  epoch: string,
  writeId: string,
  allowed: () => boolean,
) {
  const { head, named, manifest } = value;
  requireCurrent(allowed());
  return savePage(
    db,
    { ...named, base, token, writeId, editedAt: head.editedAt },
    Date.now,
    async (table, entry, outline) => {
      const known: Change | undefined = await request(table("heads").get(head.id));
      requireCurrent(
        !known ||
          known.sequence < head.sequence ||
          (!("retired" in known) && known.version === head.version),
      );
      requireCurrent(
        !(await pending(table, head.id)) && !(await request(table("conflicts").getKey(head.id))),
      );
      requireCurrent(allowed());
      table("heads").put(head, head.id);
      table("pins").put(
        { head, epoch, outline, remote: manifest, revision: entry.current, writeId } satisfies Base,
        baseKey(head.id),
      );
    },
  );
}
