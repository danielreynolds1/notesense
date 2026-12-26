import { meta, type Store } from "./store";
export type Settings = { root: string; tenant: string; history: string; readOnly?: boolean };
export function operations(_settings: Settings) {
  return {
    read: {
      status: (db: Store) => ({
        epoch: meta(db).epoch,
        queryOnly: db.prepare("PRAGMA query_only").get()?.query_only === 1,
      }),
    },
    write: { ready: (db: Store) => meta(db).position },
  };
}
export type Operations = ReturnType<typeof operations>;
export type Job = { action: string; args: unknown[] };
