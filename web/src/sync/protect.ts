import { requireCurrent } from "../storage/catalogue";
import { request, transact } from "../storage/database";
import type { Client } from "./client";
import { pending, type Guard } from "./queue";
import type { Conflict } from "./view";
import { sameHead, type Known } from "./pull";
import { download } from "./receive";

export const otherKey = (id: string) => [id, "competing"];

export async function protect(
  db: IDBDatabase,
  id: string,
  reason: Conflict["reason"],
  epoch: string,
  copyId: string,
  guard: Guard,
) {
  return transact(db, ["conflicts", "pending", "sync", "catalogue"], "readwrite", async (table) => {
    await guard(table);
    const store = table("conflicts");
    const existing: Conflict | undefined = await request(store.get(id));
    if (existing) return existing;
    if (reason !== "epoch") requireCurrent(await pending(table, id));
    const conflict: Conflict = { id, copyId, detectedAt: Date.now(), epoch, reason };
    store.add(conflict, id);
    return conflict;
  });
}

// The local page and all its pins remain authoritative until resolution.
// Failure to fetch the other side must leave the recovery decision pending.
export async function competing(
  db: IDBDatabase,
  client: Client,
  conflict: Conflict,
  server: Known,
  guard: Guard,
) {
  const { id } = conflict;
  const value =
    "retired" in server || server.expiresAt !== null ? null : await download(client, server);
  await transact(db, ["heads", "pins", "conflicts", "sync"], "readwrite", async (table) => {
    await guard(table);
    const latest: Known | undefined = await request(table("heads").get(id));
    const saved: Conflict | undefined = await request(table("conflicts").get(id));
    requireCurrent(sameHead(latest, server) && saved?.copyId === conflict.copyId);
    table("pins").put(value, otherKey(id));
    table("conflicts").put({ ...saved, epoch: client.account.epoch, ready: true, server }, id);
  });
}
