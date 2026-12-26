import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { atomic, digest, meta, type Meta, type Store } from "./store";
import { tracked } from "./schema";
import { check } from "./contract";

export type Checkpoint = Pick<Meta, "lineage" | "position" | "tip">;
export type Entry = { position: number; previous: string; digest: string; record: Uint8Array };
export function checkpoint(log: Store): Checkpoint {
  const row = log.prepare("SELECT lineage,position,tip FROM checkpoint WHERE id=1").get();
  check(row, "unavailable");
  return row as Checkpoint;
}
export function openJournal(history: string, state: Checkpoint, create = false) {
  const path = join(history, "history.sqlite");
  const fresh = !existsSync(path);
  check(!fresh || (create && state.position === 0), "unavailable");
  if (fresh) mkdirSync(history, { recursive: true, mode: 0o700 });
  const log = new DatabaseSync(path, { timeout: 5000, readOnly: !create });
  try {
    log.exec("PRAGMA synchronous=FULL;PRAGMA trusted_schema=OFF");
    if (fresh)
      atomic(log, () => {
        log.exec(`CREATE TABLE checkpoint(id INTEGER PRIMARY KEY CHECK(id=1),lineage TEXT NOT NULL,position INTEGER NOT NULL,tip TEXT NOT NULL) STRICT;
    CREATE TABLE history(position INTEGER PRIMARY KEY,previous TEXT NOT NULL,digest TEXT NOT NULL,record BLOB NOT NULL) STRICT;`);
        log.prepare("INSERT INTO checkpoint VALUES(1,?,0,'')").run(state.lineage);
      });
    check(checkpoint(log).lineage === state.lineage, "unavailable");
    return log;
  } catch (e) {
    log.close();
    throw e;
  }
}
export function chain(previous: string, position: number, record: Uint8Array) {
  return digest(JSON.stringify([previous, position, digest(record)]));
}

function flush(db: Store, log: Store) {
  const state = meta(db),
    last = checkpoint(log);
  const pending = db.prepare("SELECT * FROM outbox ORDER BY position").all() as Entry[];
  if (pending.length) {
    atomic(log, () => {
      for (const entry of pending) {
        check(chain(entry.previous, entry.position, entry.record) === entry.digest, "unavailable");
        const cursor = checkpoint(log);
        if (entry.position === cursor.position) {
          check(
            cursor.tip === entry.digest &&
              log.prepare("SELECT digest FROM history WHERE position=?").get(entry.position)
                ?.digest === entry.digest,
            "unavailable",
          );
          continue;
        }
        check(
          entry.position === cursor.position + 1 && cursor.tip === entry.previous,
          "unavailable",
        );
        log
          .prepare("INSERT INTO history VALUES(?,?,?,?)")
          .run(entry.position, entry.previous, entry.digest, entry.record);
        log.prepare("UPDATE checkpoint SET position=?,tip=?").run(entry.position, entry.digest);
      }
    });
    db.prepare("DELETE FROM outbox WHERE position<=?").run(state.position);
  }
  const end = pending.length ? checkpoint(log) : last;
  check(end.position === state.position && end.tip === state.tip, "unavailable");
}
export function reconcile(db: Store, history: string, readOnly = false) {
  const state = meta(db),
    log = openJournal(history, state, !readOnly);
  try {
    if (readOnly) {
      const end = checkpoint(log);
      check(
        !db.prepare("SELECT 1 FROM outbox").get() &&
          end.position === state.position &&
          end.tip === state.tip,
        "unavailable",
      );
    } else flush(db, log);
  } finally {
    log.close();
  }
}

export type Receipt = { actor: string; epoch: string; mutation: string; request: unknown };
// Capture only primary data, never SQL, sessions, search indexes or FTS shadow tables.
function capture<T>(db: Store, run: () => T) {
  const sessions = tracked.map((table) => db.createSession({ table }));
  try {
    const result = run();
    const record = Buffer.from(
      JSON.stringify(
        sessions.map((session) => Buffer.from(session.changeset()).toString("base64")),
      ),
    );
    const { position, tip } = meta(db);
    const next = position + 1,
      hash = chain(tip, next, record);
    db.prepare("INSERT INTO outbox VALUES(?,?,?,?)").run(next, tip, hash, record);
    db.prepare("UPDATE repository SET position=?,tip=?").run(next, hash);
    return result;
  } finally {
    for (const session of sessions) session.close();
  }
}

export function commit<T>(
  db: Store,
  history: string,
  key: Receipt,
  authorise: () => void,
  apply: () => T,
): T {
  const log = openJournal(history, meta(db), true);
  try {
    flush(db, log);
    const hash = digest(JSON.stringify(key.request));
    const result = atomic(db, () => {
      authorise();
      check(key.epoch === meta(db).epoch, "epoch");
      const row = db
        .prepare("SELECT request,result FROM receipts WHERE actor=? AND epoch=? AND mutation=?")
        .get(key.actor, key.epoch, key.mutation);
      if (row) {
        check(row.request === hash, "replay");
        return JSON.parse(String(row.result)) as T;
      }
      return capture(db, () => {
        const value = apply();
        check(!(value instanceof Promise), "unavailable");
        db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?)").run(
          key.actor,
          key.epoch,
          key.mutation,
          hash,
          JSON.stringify(value),
        );
        return value;
      });
    });
    flush(db, log);
    return result;
  } finally {
    log.close();
  }
}

// A private change never touches the shared sort key, event stream or page version.
export function changed(db: Store, page: string, viewer: string, now: number) {
  const stamp = randomUUID();
  const row = db.prepare("SELECT analysis FROM pages WHERE id=?").get(page);
  check(row, "missing");
  if (viewer) {
    db.prepare(`INSERT INTO personal VALUES(?,?,?,?) ON CONFLICT(page,author) DO UPDATE
    SET editedAt=excluded.editedAt,version=excluded.version`).run(page, viewer, now, stamp);
  } else db.prepare("UPDATE pages SET editedAt=?,version=? WHERE id=?").run(now, stamp, page);
  db.prepare("INSERT INTO events(analysis,page,viewer,stamp) VALUES(?,?,?,?)").run(
    row.analysis!,
    page,
    viewer,
    stamp,
  );
}
