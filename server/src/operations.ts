import { search } from "./search";
import { list, changes } from "./catalogue";
import { maintain } from "./maintenance";
import { publish } from "./publication";
import { availability, readHead, readPage, readItems, readObject } from "./pages";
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
    write: { settings, identity, stage, publish, maintain },
    read: {
      readHead,
      availability,
      search: (...args: Parameters<typeof search>) => {
        const start = performance.now();
        const result = search(...args);
        return { result, ms: performance.now() - start };
      },
      settings,
      identity,
      progress,
      list,
      changes,
      readPage,
      readItems,
      readObject,
    },
  };
}

export type Operations = ReturnType<typeof operations>;
export type Job = { scope: keyof Operations; action: string; owner: string; args: unknown[] };
