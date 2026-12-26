import { request, transact } from "../storage/database";
import type { Guard } from "./queue";

const duration = 12000;
type Lease = { token: string; expires: number; locked: boolean };
export class LostLease extends Error {}

// A Web Lock ends immediately when a tab exits. The durable token also fences
// suspended requests and supplies a renewable lease on browsers without locks.
export async function lead(
  db: IDBDatabase,
  token: string,
  allowed: () => boolean,
  run: (guard: Guard) => Promise<void>,
  signal: AbortSignal,
  locks: LockManager | null = navigator.locks ?? null,
  now = Date.now,
) {
  async function claim(locked: boolean) {
    if (signal.aborted || !allowed()) return false;
    const won = await transact(db, ["sync"], "readwrite", async (table) => {
      const store = table("sync");
      const current: Lease | undefined = await request(store.get("sender"));
      if (current && current.expires > now() && !(locked && current.locked)) return false;
      store.put({ token, expires: now() + duration, locked } satisfies Lease, "sender");
      return true;
    });
    if (!won) return false;
    let lost = false;
    const guard: Guard = async (table) => {
      const lease: Lease | undefined = await request(table("sync").get("sender"));
      if (lost || signal.aborted || !allowed() || lease?.token !== token || lease.expires <= now())
        throw new LostLease();
    };
    const renew = setInterval(() => {
      void transact(db, ["sync"], "readwrite", async (table) => {
        await guard(table);
        table("sync").put({ token, expires: now() + duration, locked }, "sender");
      }).catch(() => {
        lost = true;
      });
    }, duration / 3);
    try {
      await run(guard);
      return true;
    } finally {
      clearInterval(renew);
      lost = true;
      await transact(db, ["sync"], "readwrite", async (table) => {
        const store = table("sync");
        if ((await request(store.get("sender")))?.token === token) store.delete("sender");
      }).catch(() => {});
    }
  }
  if (!locks) return claim(false);
  return locks.request(db.name + "/sender", { signal }, () => claim(true));
}
