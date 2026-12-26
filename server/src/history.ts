import { DatabaseSync } from "node:sqlite";
import { existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { ensure } from "./contract";
import { identity, libraryPath, transaction, type Db } from "./database";

export const historySchema = `
  CREATE TABLE checkpoint (
    lineage TEXT PRIMARY KEY, bound INTEGER NOT NULL, position INTEGER NOT NULL
  ) STRICT;
  INSERT INTO checkpoint VALUES(lower(hex(randomblob(16))),0,0);
  CREATE TABLE outbox (
    position INTEGER PRIMARY KEY, sequence INTEGER NOT NULL UNIQUE REFERENCES events(sequence)
  ) STRICT;
`;

type Checkpoint = { lineage: string; bound: number; position: number };
export type RecordOfChange = {
  position: number;
  page: string;
  generation: number;
  action: "trash" | "restore" | "expire";
  accepted: number;
  expires: number | null;
};

export function checkpoint(db: Db) {
  const state = db.prepare("SELECT * FROM checkpoint").get() as Checkpoint | undefined;
  ensure(state, "unavailable");
  return state;
}

// Registered in the same transaction as the changed head and receipt.
// Positions never reset, even when restoring into a different epoch.
export function remember(db: Db, sequence: number) {
  ensure(db.isTransaction);
  db.exec("UPDATE checkpoint SET position=position+1");
  db.prepare("INSERT INTO outbox SELECT position,? FROM checkpoint").run(sequence);
}

function journal(db: Db, state: Checkpoint) {
  const { owner } = identity(db);
  const root = join(dirname(db.location()!), "history");
  const file = libraryPath(root, owner);
  if (!state.bound) mkdirSync(root, { recursive: true, mode: 0o700 });
  else ensure(existsSync(file), "unavailable");
  const log = new DatabaseSync(file, { timeout: 5000 });
  try {
    log.exec("PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF");
    if (!state.bound)
      transaction(log, () => {
        log.exec(`CREATE TABLE IF NOT EXISTS origin (owner TEXT PRIMARY KEY,lineage TEXT NOT NULL) STRICT;
      CREATE TABLE IF NOT EXISTS history(
        position INTEGER PRIMARY KEY, page TEXT NOT NULL, generation INTEGER NOT NULL,
        action TEXT NOT NULL CHECK(action IN ('trash','restore','expire')), accepted INTEGER NOT NULL, expires INTEGER
      ) STRICT`);
        log
          .prepare("INSERT INTO origin SELECT ?,? WHERE NOT EXISTS (SELECT 1 FROM origin)")
          .run(owner, state.lineage);
      });
    const row = log.prepare("SELECT * FROM origin").get();
    ensure(row?.owner === owner && row.lineage === state.lineage, "unavailable");
    return log;
  } catch (error) {
    log.close();
    throw error;
  }
}

// The log can live on a separate local volume. A crash between commits leaves
// the outbox intact. Verify any existing record before acknowledging a replay.
export function flush(db: Db, check = false) {
  if (!check && checkpoint(db).bound && !db.prepare("SELECT 1 FROM outbox LIMIT 1").get()) return;
  transaction(db, () => {
    const state = checkpoint(db);
    const log = journal(db, state);
    try {
      transaction(log, () => {
        const pending = db
          .prepare(`SELECT o.position,e.page,e.generation,e.action,e.accepted,e.expires
          FROM outbox o JOIN events e ON e.sequence=o.sequence ORDER BY o.position`)
          .all() as RecordOfChange[];
        const end = Number(
          log.prepare("SELECT ifnull(max(position),0) AS n FROM history").get()!.n,
        );
        ensure(end >= state.position - pending.length && end <= state.position, "unavailable");
        const append = log.prepare("INSERT INTO history VALUES(?,?,?,?,?,?)");
        const matches = log.prepare(
          "SELECT 1 FROM history WHERE position=? AND page=? AND generation=? AND action=? AND accepted=? AND expires IS ?",
        );
        for (const entry of pending) {
          const args = [
            entry.position,
            entry.page,
            entry.generation,
            entry.action,
            entry.accepted,
            entry.expires,
          ];
          if (entry.position > end) append.run(...args);
          else ensure(matches.get(...args), "unavailable");
        }
      });
      db.exec("DELETE FROM outbox; UPDATE checkpoint SET bound=1");
    } finally {
      log.close();
    }
  });
}

export function replay(db: Db, apply: (record: RecordOfChange) => void) {
  const state = checkpoint(db);
  ensure(state.bound, "unavailable");
  const log = journal(db, state);
  try {
    const extent = log
      .prepare("SELECT count(*) AS n,ifnull(max(position),0) AS last FROM history")
      .get()!;
    ensure(extent.n === extent.last && Number(extent.n) >= state.position, "unavailable");
    transaction(db, () => {
      let last = state.position;
      for (const row of log
        .prepare("SELECT * FROM history WHERE position>? ORDER BY position")
        .iterate(last)) {
        const event = row as RecordOfChange;
        ensure(event.position === ++last, "unavailable");
        apply(event);
      }
      db.prepare("UPDATE checkpoint SET position=?").run(last);
    });
  } finally {
    log.close();
  }
  flush(db, true);
}
