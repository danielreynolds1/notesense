import { accountTables, queueSave } from "../sync/queue";
import type { Outline } from "../sync/delta";
import type { NoteItem } from "../model/page";
import { findEntry, ownedEntry, requireCurrent, sameVersion, type Entry } from "./catalogue";
import { documentStores, pageRange, request, transact, type Tables } from "./database";
import {
  editions,
  manifest,
  publish,
  publishedPrefix,
  readEditions,
  type Manifest,
} from "./editions";
import {
  decodeItem,
  decodePage,
  encodeItem,
  encodePage,
  type NamedPage,
  type PageDocument,
  type StoredItem,
} from "./document";
import { fields, identifier, valid } from "./validation";

type Ref = readonly [item: string, revision: number];
type ItemIndex = Map<string, Map<NoteItem, Ref>>;
type Revision = { writeId: string; savedAt: number; document: PageDocument<Ref, Manifest> };

// The index uses immutable item identity, scoped to a layer. A payload removed
// from the current revision is still needed by the previous one for one save.
export type Snapshot = NamedPage &
  Readonly<{
    entry: Entry;
    revision: number;
    index: ItemIndex;
    retire: IDBValidKey[];
    recovery?: string;
  }>;

export type Save = NamedPage &
  Readonly<{
    base: Snapshot | null;
    editedAt: number;
    token: string;
    writeId: string;
  }>;

function remember(index: ItemIndex, layer: string, item: NoteItem, ref: Ref) {
  let items = index.get(layer);
  if (!items) index.set(layer, (items = new Map()));
  items.set(item, ref);
}

export async function readPage(
  db: IDBDatabase,
  id: string,
  which: "current" | "previous" = "current",
  includeRemoved = false,
): Promise<Snapshot> {
  const { entry, revision, raw, keys, items, missing, recovery, verified } = await transact(
    db,
    ["catalogue", "revisions", "items", ...documentStores],
    "readonly",
    async (table) => {
      const entry = await findEntry(table, id);
      requireCurrent(entry && entry.id === id && (includeRemoved || entry.deletedAt === null));
      const revision = entry[which];
      valid(revision && Number.isSafeInteger(revision) && revision > 0);
      const range = pageRange(id);
      const [raw, keys, items] = await Promise.all([
        request(table("revisions").get([id, revision])),
        request(table("items").getAllKeys(range)),
        request(table("items").getAll(range)),
      ]);
      const data = fields(raw, ["writeId", "savedAt", "document"]);
      const { document, missing, recovery, verified } = await readEditions(
        table,
        id,
        data.document,
      );
      return {
        entry,
        revision,
        raw: { ...data, document },
        keys,
        items,
        missing,
        recovery,
        verified,
      };
    },
  );

  valid(which === "current" || !recovery);
  const data = fields(raw, ["writeId", "savedAt", "document"]);
  identifier(data.writeId);
  valid(data.savedAt === (which === "current" ? entry.savedAt : entry.previousTime));
  if (which === "current") valid(data.writeId === entry.writeId);
  const unused = new Map(keys.map((key, i) => [JSON.stringify(key), i]));
  const index: ItemIndex = new Map();
  const named = decodePage(
    data.document,
    (ref, layer) => {
      valid(Array.isArray(ref) && ref.length === 2);
      const itemId = identifier(ref[0]);
      const version = ref[1];
      valid(Number.isSafeInteger(version) && version > 0 && version <= revision);
      const key = JSON.stringify([id, layer, itemId, version]);
      const offset = unused.get(key);
      valid(offset !== undefined);
      unused.delete(key);
      const item = decodeItem(items[offset]);
      valid(item.id === itemId);
      remember(index, layer, item, [itemId, version]);
      return item;
    },
    verified,
    missing,
  );
  valid(named.page.id === id && (which === "previous" || named.title === entry.title));
  return {
    ...named,
    entry,
    revision,
    index,
    retire: Array.from(unused.values(), (i) => keys[i]!),
    ...(recovery && { recovery }),
  };
}

export async function readCopy(
  db: IDBDatabase,
  id: string,
  newId: string,
  which: "current" | "previous" = "current",
): Promise<NamedPage> {
  const source = await readPage(db, id, which);
  valid(!source.recovery);
  const suffix = which === "current" ? " (copy)" : " (recovered)";
  return { page: { ...source.page, id: newId }, title: source.title + suffix };
}

function prepare({ base, page, title }: Pick<Save, "page" | "base" | "title">, revision: number) {
  const prefix = publishedPrefix(page.background, base?.page.background);
  const index: ItemIndex = new Map();
  const changed: [IDBValidKey, StoredItem][] = [];
  const retire: IDBValidKey[] = [];
  // Validate the page structure and only revisit payloads that haven't already
  // passed validation. The model treats all accepted items as immutable.
  const formatVersion = page.background.kind === "document" ? 2 : 1;
  decodePage(
    { formatVersion, page, title },
    (raw, layer) => {
      const item = raw as NoteItem;
      const previous = base?.index.get(layer)?.get(item);
      if (!previous) {
        const payload = encodeItem(item);
        decodeItem(payload);
        changed.push([[page.id, layer, item.id, revision], payload]);
      }
      remember(index, layer, item, previous ?? [item.id, revision]);
      return item;
    },
    prefix,
  );
  const full = encodePage({ page, title }, (item, layer) => index.get(layer)!.get(item)!);
  const document = { ...full, page: { ...full.page, background: manifest(page.background) } };
  if (base) {
    for (const [layer, items] of base.index) {
      const next = index.get(layer);
      for (const [item, [id, version]] of items)
        if (!next?.has(item)) retire.push([page.id, layer, id, version]);
    }
  }
  return { document, changed, retire, index, published: prefix.length };
}

// Conflict recovery can publish two complete pages in a single transaction.
// The caller has already acquired both writers and checked the old versions.
export function writeInitial(table: Tables, named: NamedPage, writeId: string, editedAt: number) {
  const { page, title } = named;
  const { id } = page;
  const { document, changed } = prepare({ ...named, base: null }, 1);
  const savedAt = Date.now();
  const entry: Entry = {
    id,
    title,
    editedAt,
    savedAt,
    writeId,
    current: 1,
    previous: null,
    previousTime: null,
    generation: 1,
    deletedAt: null,
  };
  publish(table, id, editions(page.background), 0);
  for (const [key, payload] of changed) table("items").add(payload, key);
  table("revisions").add({ writeId, savedAt, document } satisfies Revision, [id, 1]);
  table("catalogue").add(entry, id);
  return { entry, outline: document };
}

export type Commit = (table: Tables, entry: Entry, document: Outline) => Promise<void>;

export async function savePage(
  db: IDBDatabase,
  save: Save,
  now = Date.now,
  commit?: Commit,
): Promise<Snapshot> {
  const { base, page, title, editedAt, token, writeId } = save;
  valid(!base?.recovery);
  const id = page.id;
  requireCurrent(!base || (id === base.entry.id && base.entry.current === base.revision));
  const revision = (base?.revision ?? 0) + 1;
  const generation = base?.entry.generation ?? 1;
  const { document, changed, retire, index, published } = prepare(save, revision);
  const entry = await transact(
    db,
    ["catalogue", "revisions", "items", "writers", ...documentStores, ...accountTables(db)],
    "readwrite",
    async (table) => {
      const head = await ownedEntry(table, id, token, now);
      requireCurrent(!head || (head.deletedAt === null && head.generation === generation));
      // A previous attempt may have committed just before its acknowledgement was lost.
      if (head?.current === revision && head.writeId === writeId) return null;
      requireCurrent(sameVersion(head, base?.entry));
      const savedAt = now();
      const next: Entry = {
        id,
        title,
        editedAt,
        savedAt,
        current: revision,
        writeId,
        generation,
        deletedAt: null,
        previous: head?.current ?? null,
        previousTime: head?.savedAt ?? null,
      };
      const items = table("items");
      publish(table, id, editions(page.background), published);
      for (const [key, payload] of changed) items.add(payload, key);
      if (commit) await commit(table, next, document);
      else if (db.objectStoreNames.contains("pending"))
        await queueSave(table, next, document, base?.retire ?? []);
      for (const key of base?.retire ?? []) items.delete(key);
      const revisions = table("revisions");
      if (head?.previous) revisions.delete([id, head.previous]);
      revisions.add({ writeId, savedAt, document } satisfies Revision, [id, revision]);
      // Never upsert a missing page on the update path.
      if (head) table("catalogue").put(next, id);
      else table("catalogue").add(next, id);
      return next;
    },
  );
  if (!entry) {
    const found = await readPage(db, id);
    requireCurrent(
      !found.recovery && found.entry.writeId === writeId && found.entry.generation === generation,
    );
    return found;
  }
  return { page, title, entry, revision, index, retire };
}
