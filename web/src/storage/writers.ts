import { findEntry, type Entry, type Writer } from "./catalogue";
import { request, transact } from "./database";

const leaseMs = 30_000;
export const renewalMs = 10_000;

export type Ownership = {
  token: string;
  current: () => boolean;
  renew: () => Promise<boolean>;
  release: () => Promise<void>;
};
export type Access = { entry: Entry | undefined; owner: Ownership | null };

// A busy lock is a definitive denial. Only the absence of the API permits
// proceeding without one. Keep the request alive until the owner lets go.
async function reserve(locks: LockManager, name: string) {
  return new Promise<(() => void) | null>((resolve, reject) => {
    void locks
      .request(name, { ifAvailable: true }, (lock) => {
        if (!lock) {
          resolve(null);
          return;
        }
        return new Promise<void>((release) => resolve(release));
      })
      .catch(reject);
  });
}

export async function claimPage(
  db: IDBDatabase,
  id: string,
  token: string,
  now = Date.now,
  locks: LockManager | null = navigator.locks ?? null,
): Promise<Access> {
  const unlock = locks ? await reserve(locks, db.name + "/page/" + id) : null;
  if (locks && !unlock) {
    const entry = await transact(db, ["catalogue"], "readonly", (table) => findEntry(table, id));
    return { entry, owner: null };
  }
  const method = unlock ? "lock" : "lease";
  let expiresAt = 0;
  let released = false;
  try {
    const entry = await transact(db, ["writers", "catalogue"], "readwrite", async (table) => {
      const writers = table("writers");
      const previous: Writer | undefined = await request(writers.get(id));
      const entry = await findEntry(table, id);
      // Holding the Web Lock proves an earlier Web Lock owner has left,
      // even if closing its tab interrupted cleanup of the writer row.
      const canReplace = method === "lock" && previous?.method === "lock";
      if (!previous || previous.expiresAt <= now() || canReplace) {
        expiresAt = now() + leaseMs;
        writers.put({ token, method, expiresAt } satisfies Writer, id);
      }
      return entry;
    });
    if (!expiresAt) {
      unlock?.();
      return { entry, owner: null };
    }
    const owner: Ownership = {
      token,
      current: () => !released && now() < expiresAt,
      async renew() {
        if (released) return false;
        const next = await transact(db, ["writers"], "readwrite", async (table) => {
          const writers = table("writers");
          const writer: Writer | undefined = await request(writers.get(id));
          if (released || writer?.token !== token) return 0;
          const next = now() + leaseMs;
          writers.put({ ...writer, expiresAt: next }, id);
          return next;
        });
        expiresAt = next;
        return !released && !!next;
      },
      async release() {
        if (released) return;
        released = true;
        try {
          await transact(db, ["writers"], "readwrite", async (table) => {
            const writers = table("writers");
            const writer: Writer | undefined = await request(writers.get(id));
            if (writer?.token === token) writers.delete(id);
          });
        } finally {
          unlock?.();
        }
      },
    };
    return { entry, owner };
  } catch (error) {
    unlock?.();
    throw error;
  }
}
