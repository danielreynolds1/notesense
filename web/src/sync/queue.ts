import { requireCurrent, type Entry } from "../storage/catalogue";
import { accountStores, request, transact, type Tables } from "../storage/database";
import type { Outline } from "./delta";
import type { Change, Head, Manifest, Publication } from "./protocol";

export type Base = {
  epoch: string;
  head: Head;
  revision: number;
  writeId: string;
  outline: Outline;
  remote: Manifest;
};
export type Operation = {
  kind: "save" | "trash" | "restore";
  mutation: string;
  revision: number;
  writeId: string;
  frozen?: boolean;
  submitted?: boolean;
  title?: string;
};
export type Pending = {
  id: string;
  epoch: string;
  base: string | null;
  operations: Operation[];
};
export type Flight = {
  request: Publication;
  operation: Operation;
  submitted: boolean;
};
export type Guard = (table: Tables) => Promise<void>;
export const accountTables = (db: IDBDatabase) =>
  db.objectStoreNames.contains("pending") ? [...accountStores] : [];
export const baseKey = (id: string) => [id, "base"];
export const outlineKey = (id: string, mutation: string) => [id, "save", mutation];
export const flightKey = (id: string) => [id, "flight"];
export const itemKey = (id: string, layer: string, item: string, revision: number) => [
  id,
  "item",
  layer,
  item,
  revision,
];
export const readBase = (table: Tables, id: string): Promise<Base | undefined> =>
  request(table("pins").get(baseKey(id)));
export const pending = (table: Tables, id: string): Promise<Pending | undefined> =>
  request(table("pending").get(id));
export const readFlight = (table: Tables, id: string): Promise<Flight | undefined> =>
  request(table("pins").get(flightKey(id)));
export function initialiseEpoch(db: IDBDatabase, epoch: string) {
  return transact(db, ["sync"], "readwrite", async (table) => {
    const store = table("sync");
    if (!(await request(store.get("epoch")))) store.put(epoch, "epoch");
  });
}

export async function startQueue(
  table: Tables,
  id: string,
  kind: Operation["kind"],
): Promise<Pending> {
  const existing = await pending(table, id);
  if (existing) return existing;
  const base = await readBase(table, id);
  const known: Change | undefined = await request(table("heads").get(id));
  // Only an explicitly chosen recovery copy can use a different identity.
  if (!base && kind === "save") requireCurrent(!known);
  const version = base?.head.version ?? (known && !("retired" in known) ? known.version : null);
  const epoch = base?.epoch ?? (await request(table("sync").get("epoch"))) ?? "";
  return { id, epoch, base: version, operations: [] };
}

// The current and previous saves rotate independently of the last published
// base, the frozen request and any successors waiting behind a lifecycle event.
async function references(table: Tables, id: string, queue: Pending | undefined) {
  const base = await readBase(table, id);
  const outlines: Outline[] = base ? [base.outline] : [];
  for (const op of queue?.operations ?? [])
    if (op.kind === "save") {
      const outline: Outline | undefined = await request(
        table("pins").get(outlineKey(id, op.mutation)),
      );
      requireCurrent(outline);
      outlines.push(outline);
    }
  const keep = new Set<string>();
  for (const document of outlines)
    for (const layer of document.page.layers)
      for (const [item, revision] of layer.items)
        keep.add(JSON.stringify(itemKey(id, layer.id, item, revision)));
  return keep;
}

export async function retain(
  table: Tables,
  id: string,
  queue: Pending | undefined,
  retire: IDBValidKey[] = [],
) {
  const pins = table("pins");
  const keys = await request(pins.getAllKeys(IDBKeyRange.bound([id, "item"], [id, "item", []])));
  if (!retire.length && !keys.length) return;
  const keep = await references(table, id, queue);
  for (const key of keys) if (!keep.has(JSON.stringify(key))) pins.delete(key);
  await Promise.all(
    retire.map(async (key) => {
      const [, layer, item, revision] = key as [string, string, string, number];
      const pin = itemKey(id, layer, item, revision);
      if (!keep.has(JSON.stringify(pin))) return;
      const data = await request(table("items").get(key));
      requireCurrent(data);
      pins.put(data, pin);
    }),
  );
}

export async function queueSave(
  table: Tables,
  entry: Entry,
  outline: Outline,
  retire: IDBValidKey[],
) {
  const { id, writeId, current } = entry;
  const queue = await startQueue(table, id, "save");
  const tail = queue.operations.at(-1);
  if (tail?.kind === "save" && !tail.frozen) {
    table("pins").delete(outlineKey(id, tail.mutation));
    queue.operations.pop();
  }
  queue.operations.push({ kind: "save", mutation: writeId, revision: current, writeId });
  table("pins").add(outline, outlineKey(id, writeId));
  table("pending").put(queue, id);
  await retain(table, id, queue, retire);
}

export async function queueLifecycle(
  table: Tables,
  entry: Entry,
  kind: "trash" | "restore",
  mutation: string,
) {
  const queue = await startQueue(table, entry.id, kind);
  const tail = queue.operations.at(-1);
  requireCurrent(tail?.kind !== kind && (queue.base !== null || queue.operations.length));
  queue.operations.push({ kind, mutation, revision: entry.current, writeId: entry.writeId });
  table("pending").put(queue, entry.id);
}
