import { requireCurrent } from "../storage/catalogue";
import { accountStores, request, transact } from "../storage/database";
import type { Client } from "./client";
import type { RemotePage } from "./protocol";
import { sameHead, type Known } from "./pull";
import { baseKey, pending, readBase, type Guard } from "./queue";
import type { Conflict } from "./view";

// Object member order is immaterial. Layer/item/edition order and immutable
// payload identities must agree before an old receipt can adopt a new version.
function canonical(_key: string, value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
}

// A restore rotates every version and may move the catalogue backwards. A
// device can still have a newer complete page even when its outbox was empty.
// The durable flag survives interruption and is consumed only after a full pass.
export async function reviewRecovery(
  db: IDBDatabase,
  client: Client,
  guard: Guard,
  nextId: () => string,
) {
  const epoch = client.account.epoch;
  const ids = await transact(db, ["sync", "catalogue"], "readonly", async (table) =>
    (await request(table("sync").get("reviewEpoch"))) === epoch
      ? request(table("catalogue").getAllKeys())
      : null,
  );
  if (!ids) return [];
  const reviewed: string[] = [];
  for (const id of ids) {
    if (typeof id !== "string") continue;
    const input = await transact(db, [...accountStores], "readonly", async (table) => {
      const base = await readBase(table, id);
      if (!base || base.epoch === epoch || (await request(table("conflicts").getKey(id)))) return;
      const first = (await pending(table, id))?.operations[0];
      if (first && first.kind !== "restore") return;
      const head: Known | undefined = await request(table("heads").get(id));
      requireCurrent(head);
      return { base, head };
    });
    if (!input) continue;
    const { base, head } = input;
    let matches = false;
    if (!("retired" in head) && head.expiresAt === null) {
      const remote = await client.request<RemotePage>(
        "/pages/" +
          encodeURIComponent(id) +
          "?manifest=1&version=" +
          encodeURIComponent(head.version),
      );
      requireCurrent(sameHead(remote.head, head));
      matches =
        JSON.stringify(remote.manifest, canonical) === JSON.stringify(base.remote, canonical);
    }
    await transact(db, [...accountStores], "readwrite", async (table) => {
      await guard(table);
      const stored = await readBase(table, id);
      const first = (await pending(table, id))?.operations[0];
      if (!stored || stored.epoch === epoch || (first && first.kind !== "restore")) return;
      requireCurrent(
        stored.writeId === base.writeId && sameHead(head, await request(table("heads").get(id))),
      );
      if (matches && !("retired" in head))
        table("pins").put({ ...stored, epoch, head }, baseKey(id));
      else if (
        ("retired" in head && (!head.absent || base.head.expiresAt !== null)) ||
        (!("retired" in head) && head.expiresAt !== null)
      ) {
        // Retain the obsolete version as a precondition, never as an
        // acknowledgement of contents we cannot inspect while in Trash.
        table("pins").put({ ...stored, epoch }, baseKey(id));
      } else {
        table("conflicts").add(
          {
            id,
            copyId: nextId(),
            detectedAt: Date.now(),
            epoch,
            reason: "epoch",
          } satisfies Conflict,
          id,
        );
      }
    });
    reviewed.push(id);
  }
  await transact(db, ["sync"], "readwrite", async (table) => {
    await guard(table);
    if ((await request(table("sync").get("reviewEpoch"))) === epoch)
      table("sync").delete("reviewEpoch");
  });
  return reviewed;
}
