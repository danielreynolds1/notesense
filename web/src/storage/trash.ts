import { accountTables, queueLifecycle } from "../sync/queue";
import { findEntry, ownedEntry, requireCurrent, sameVersion, type Entry } from "./catalogue";
import { documentStores, pageRange, request, transact, type Tables } from "./database";

export const retention = 30 * 24 * 60 * 60 * 1000;
export const expired = (row: Entry, now: number) =>
  row.deletedAt !== null && row.deletedAt + retention <= now;

async function forgetLast(table: Tables, id: string) {
  const preferences = table("preferences");
  if ((await request(preferences.get("last"))) === id) preferences.delete("last");
}

export function changeTrash(
  db: IDBDatabase,
  expected: Entry,
  token: string,
  action: "remove" | "restore",
  now = Date.now,
) {
  return transact(
    db,
    ["catalogue", "writers", "preferences", ...accountTables(db)],
    "readwrite",
    async (table) => {
      const { id } = expected;
      const head = await ownedEntry(table, id, token, now);
      requireCurrent(head && sameVersion(expected, head));
      const time = now();
      if (action === "remove") {
        requireCurrent(head.deletedAt === null);
        await forgetLast(table, id);
      } else {
        requireCurrent(head.deletedAt !== null);
        if (expired(head, time)) throw new Error("This page has reached its 30-day expiry.");
      }
      const next: Entry = {
        ...head,
        generation: head.generation + 1,
        deletedAt: action === "restore" ? null : time,
      };
      if (db.objectStoreNames.contains("pending"))
        await queueLifecycle(
          table,
          head,
          action === "remove" ? "trash" : "restore",
          crypto.randomUUID(),
        );
      table("catalogue").put(next, id);
      table("writers").delete(id);
      return next;
    },
  );
}

// A delayed cleanup job is only allowed to purge the same deletion it observed.
export function purgePage(db: IDBDatabase, expected: Entry, now = Date.now) {
  return transact(
    db,
    ["catalogue", "revisions", "items", "preferences", "writers", ...documentStores],
    "readwrite",
    async (table) => {
      const { id } = expected;
      const head = await findEntry(table, id);
      if (!head || !sameVersion(head, expected) || !expired(head, now())) return false;
      const range = pageRange(id);
      table("items").delete(range);
      table("revisions").delete(range);
      for (const store of documentStores) table(store).delete(range);
      table("preferences").delete(["view", id]);
      await forgetLast(table, id);
      table("writers").delete(id);
      table("catalogue").delete(id);
      return true;
    },
  );
}
