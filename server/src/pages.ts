import type {
  Edition,
  Head,
  ItemRequest,
  Manifest,
  Payloads,
  RemotePage,
} from "../../web/src/sync/protocol";
import { ensure } from "./contract";
import { transaction, type Db } from "./database";

export type Current = Head & { revision: number };

export function current(db: Db, id: string) {
  return db.prepare("SELECT * FROM pages WHERE id=?").get(id) as Current | undefined;
}

export function storeRevision(
  db: Db,
  next: Current,
  manifest: Manifest,
  mutation: string,
  changed: Payloads,
  appended: readonly Edition[],
) {
  ensure(db.isTransaction && manifest.page.id === next.id && next.title === manifest.title);
  db.prepare(`INSERT INTO pages VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET
    title=excluded.title,version=excluded.version,revision=excluded.revision,generation=excluded.generation,
    sequence=excluded.sequence,editedAt=excluded.editedAt,expiresAt=excluded.expiresAt`).run(
    next.id,
    next.title,
    next.version,
    next.revision,
    next.generation,
    next.sequence,
    next.editedAt,
    next.expiresAt,
  );
  const item = db.prepare("INSERT INTO items VALUES (?,?,?,?,?)");
  for (const [layer, payload] of changed)
    item.run(next.id, layer, payload.id, mutation, JSON.stringify(payload));
  const add = db.prepare("INSERT INTO editions VALUES (?,?,?,?)");
  const ids = manifest.page.background.map((e) => e.id);
  appended.forEach((edition, index) =>
    add.run(next.id, edition.id, ids.length - appended.length + index, JSON.stringify(edition)),
  );
  // Each immutable edition and item payload lives once. Recovery slots contain only references.
  db.prepare("INSERT INTO revisions VALUES(?,?,?)").run(
    next.id,
    next.revision,
    JSON.stringify({ ...manifest, page: { ...manifest.page, background: ids } }),
  );
}

export function readManifest(db: Db, id: string, revision: number): Manifest {
  const row = db
    .prepare("SELECT manifest FROM revisions WHERE page=? AND revision=?")
    .get(id, revision);
  ensure(row, "unavailable");
  const stored = JSON.parse(String(row.manifest));
  const editions = db
    .prepare("SELECT descriptor FROM editions WHERE page=? ORDER BY ordinal LIMIT ?")
    .all(id, stored.page.background.length)
    .map((r) => JSON.parse(String(r.descriptor)) as Edition);
  ensure(
    stored.page.background.length === editions.length &&
      editions.every((e, i) => e.id === stored.page.background[i]),
    "unavailable",
  );
  return { ...stored, page: { ...stored.page, background: editions } };
}

export function payloads(db: Db, manifest: Manifest, wanted?: ItemRequest["items"]): Payloads {
  const keys = wanted && new Set(wanted.map((pair) => JSON.stringify(pair)));
  ensure(!keys || keys.size === wanted!.length);
  const statement = db.prepare(
    "SELECT data FROM items WHERE page=? AND layer=? AND item=? AND mutation=?",
  );
  const items: Payloads = [];
  for (const layer of manifest.page.layers) {
    for (const [id, mutation] of layer.items) {
      if (keys && !keys.delete(JSON.stringify([layer.id, id]))) continue;
      const row = statement.get(manifest.page.id, layer.id, id, mutation);
      ensure(row, "unavailable");
      items.push([layer.id, JSON.parse(String(row.data))]);
    }
  }
  ensure(!keys?.size, "missing");
  return items;
}

export function availability(db: Db, id: string) {
  return {
    available: !db
      .prepare("SELECT 1 FROM pages WHERE id=? UNION ALL SELECT 1 FROM retired WHERE id=? LIMIT 1")
      .get(id, id),
  };
}

export function active(db: Db, id: string, version?: string) {
  const head = current(db, id);
  ensure(head && head.expiresAt === null, "missing");
  if (version !== undefined) ensure(head.version === version, "stale");
  return head;
}

export function readHead(db: Db, id: string, version?: string): Head {
  const {
    title,
    generation,
    version: current,
    editedAt,
    sequence,
    expiresAt,
  } = active(db, id, version);
  return { id, title, version: current, generation, editedAt, sequence, expiresAt };
}

export function readPage(db: Db, id: string, version?: string, metadataOnly = false): RemotePage {
  return transaction(
    db,
    () => {
      const { revision, ...head } = active(db, id, version);
      const manifest = readManifest(db, id, revision);
      return { head, manifest, items: metadataOnly ? [] : payloads(db, manifest) };
    },
    "read",
  );
}

export function readItems(db: Db, id: string, request: ItemRequest) {
  return transaction(
    db,
    () => {
      const head = active(db, id, request.version);
      return payloads(db, readManifest(db, id, head.revision), request.items);
    },
    "read",
  );
}

export function readObject(db: Db, id: string, version: string, object: string) {
  return transaction(
    db,
    () => {
      active(db, id, version);
      const result = db
        .prepare("SELECT contents FROM resources WHERE id=? AND published=?")
        .get(object, id);
      ensure(result?.contents instanceof Uint8Array, "missing");
      return result.contents;
    },
    "read",
  );
}
