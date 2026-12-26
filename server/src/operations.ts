import { readPage, readItems, readObject } from "./pages";
import { stage, progress } from "./uploads";
import { sessions } from "./sessions";
import { identity, provision, settings, type Db } from "./database";

// Explicit allowlist for the worker protocol. No SQL or database paths cross the API.
export function operations(root: string) {
  return {
    control: {
      ...sessions,
      settings,
      provision: (db: Db, issuer: string, subject: string) => provision(db, root, issuer, subject),
      owners: (db: Db) =>
        db
          .prepare("SELECT owner FROM accounts WHERE ready=1")
          .all()
          .map((row) => String(row.owner)),
    },
    write: { settings, identity, stage },
    read: { settings, identity, progress, readPage, readItems, readObject },
  };
}

export type Operations = ReturnType<typeof operations>;
export type Job = { scope: keyof Operations; action: string; owner: string; args: unknown[] };
