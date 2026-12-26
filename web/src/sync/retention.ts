import { ownedEntry, sameVersion, requireCurrent, type Entry } from "../storage/catalogue";
import { request, transact } from "../storage/database";
import { forgetContent, contentStores } from "./cache";
import { recoveryMs } from "./protocol";
import { sameHead, type Known } from "./pull";
import { pending, readBase } from "./queue";

export function deletion(head: Known, now: number) {
  if ("retired" in head) return "purge";
  if (head.expiresAt === null) return null;
  return head.expiresAt <= now ? "purge" : head.expiresAt - recoveryMs;
}

// Check the observed generation inside the same transaction as deletion.
// A pending write, newer visit, restored head or interrupted catalogue stops it.
export function applyLifecycle(
  db: IDBDatabase,
  expected: Entry,
  known: Known,
  token: string,
  valid: () => boolean,
  now = Date.now,
) {
  const { id } = expected;
  return transact(db, [...contentStores], "readwrite", async (table) => {
    const row = await ownedEntry(table, id, token, now);
    const head: Known | undefined = await request(table("heads").get(id));
    if (
      !row ||
      !sameVersion(row, expected) ||
      !head ||
      !sameHead(head, known) ||
      (await pending(table, id)) ||
      (await request(table("conflicts").getKey(id)))
    )
      return false;
    const base = await readBase(table, id);
    const sync = table("sync");
    if (
      base?.writeId !== row.writeId ||
      base.revision !== row.current ||
      base.epoch !== (await request(sync.get("epoch"))) ||
      (await request(sync.get("progress")))?.pass ||
      (!head.absent &&
        (base.head.generation > head.generation || base.head.sequence > head.sequence))
    )
      return false;
    const deletedAt = deletion(head, now());
    if (deletedAt === row.deletedAt || !valid()) return false;
    if (deletedAt === "purge") await forgetContent(table, id);
    else {
      table("catalogue").put({ ...row, deletedAt, generation: row.generation + 1 }, id);
      if ((await request(table("preferences").get("last"))) === id)
        table("preferences").delete("last");
    }
    requireCurrent(valid());
    return true;
  });
}
