import { ownedEntry, requireCurrent } from "../storage/catalogue";
import {
  accountStores,
  documentStores,
  pageRange,
  request,
  transact,
  type Tables,
} from "../storage/database";
import { claimPage } from "../storage/writers";
import { pending, readBase } from "./queue";

export const contentStores = [
  "catalogue",
  "writers",
  "items",
  "revisions",
  "preferences",
  ...documentStores,
  ...accountStores,
] as const;

export async function forgetContent(table: Tables, id: string) {
  const range = pageRange(id);
  for (const store of ["items", "revisions", "pins", ...documentStores] as const)
    table(store).delete(range);
  table("catalogue").delete(id);
  table("preferences").delete(["view", id]);
  if ((await request(table("preferences").get("last"))) === id) table("preferences").delete("last");
  table("writers").delete(id);
}

// Keep the remote listing. Only a complete acknowledgement for the current
// local save allows removing its bytes. A writer in any tab takes precedence.
export async function removeDownloads(
  db: IDBDatabase,
  allowed: () => boolean,
  nextId: () => string,
) {
  const ids = await transact(db, ["catalogue"], "readonly", (table) =>
    request(table("catalogue").getAllKeys()),
  );
  const removed: string[] = [];
  for (const key of ids) {
    requireCurrent(allowed());
    if (typeof key !== "string") continue;
    const { owner } = await claimPage(db, key, nextId());
    if (!owner) continue;
    try {
      const cleared = await transact(db, [...contentStores], "readwrite", async (table) => {
        const row = await ownedEntry(table, key, owner.token, Date.now);
        if (!row || (await pending(table, key)) || (await request(table("conflicts").get(key))))
          return false;
        const base = await readBase(table, key);
        if (base?.writeId !== row.writeId || base.revision !== row.current) return false;
        requireCurrent(allowed());
        await forgetContent(table, key);
        return true;
      });
      if (cleared) removed.push(key);
    } finally {
      await owner.release();
    }
  }
  return { removed, kept: ids.length - removed.length };
}
