import { ownedEntry, requireCurrent, sameVersion, type Entry } from "../storage/catalogue";
import { request, transact } from "../storage/database";
import { readPage, writeInitial } from "../storage/pages";
import { claimPage, type Ownership } from "../storage/writers";
import { contentStores, forgetContent } from "./cache";
import { otherKey } from "./protect";
import { sameHead, type Known } from "./pull";
import { baseKey, pending, queueSave, type Base } from "./queue";
import type { Download } from "./receive";
import type { Conflict } from "./view";

export type Decision = { conflict: Conflict; entry: Entry; keep: boolean };

// No network, locking or object preparation can straddle the commit. A stable
// copy ID and add-only inserts make retries safe even after an uncertain result.
export async function resolveConflict(
  db: IDBDatabase,
  { conflict, entry, keep }: Decision,
  token: string | undefined,
  nextId: () => string,
  current: () => boolean,
) {
  const { id, copyId, server, epoch } = conflict;
  requireCurrent(current() && conflict.ready && server && entry.id === id && id !== copyId);
  let original: Ownership | null = null;
  let copy: Ownership | null = null;
  try {
    if (!token) original = (await claimPage(db, id, nextId())).owner;
    const writer = token ?? original?.token;
    requireCurrent(writer);
    const local = keep ? await readPage(db, id, "current", true) : null;
    if (local) {
      requireCurrent(!local.recovery && sameVersion(local.entry, entry));
      copy = (await claimPage(db, copyId, nextId())).owner;
      requireCurrent(copy);
    }
    return await transact(db, [...contentStores], "readwrite", async (table) => {
      const saved: Conflict | undefined = await request(table("conflicts").get(id));
      const known: Known | undefined = await request(table("heads").get(id));
      const other: Download | null | undefined = await request(table("pins").get(otherKey(id)));
      const row = await ownedEntry(table, id, writer, Date.now);
      requireCurrent(
        saved?.ready &&
          saved.epoch === epoch &&
          saved.copyId === copyId &&
          sameVersion(row, entry) &&
          sameHead(saved.server, server) &&
          sameHead(known, server) &&
          (await request(table("sync").get("epoch"))) === epoch,
      );
      if ("retired" in server || server.expiresAt !== null) requireCurrent(other === null);
      else requireCurrent(other && sameHead(other.head, server) && other.named.page.id === id);

      if (local && copy) {
        requireCurrent(
          !(await ownedEntry(table, copyId, copy.token, Date.now)) &&
            !(await pending(table, copyId)) &&
            !(await request(table("heads").getKey(copyId))),
        );
        const fresh = writeInitial(
          table,
          { page: { ...local.page, id: copyId }, title: local.title + " (copy)" },
          nextId(),
          Date.now(),
        );
        await queueSave(table, fresh.entry, fresh.outline, []);
      }
      await forgetContent(table, id);
      table("pending").delete(id);
      table("conflicts").delete(id);
      if (other) {
        const writeId = nextId();
        const { outline } = writeInitial(table, other.named, writeId, other.head.editedAt);
        table("pins").add(
          {
            epoch,
            head: other.head,
            writeId,
            revision: 1,
            outline,
            remote: other.manifest,
          } satisfies Base,
          baseKey(id),
        );
      }
      requireCurrent(current());
      return keep ? copyId : other ? id : undefined;
    });
  } finally {
    await Promise.all([copy?.release(), original?.release()]).catch(() => {});
  }
}
