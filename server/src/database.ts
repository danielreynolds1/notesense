import { historySchema, flush } from "./history";
import { pages, searchIndex, publicationLog } from "./schema";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { ensure } from "./contract";

export type Db = DatabaseSync;
export const controlSchema = [
  `CREATE TABLE accounts (
    owner TEXT PRIMARY KEY, issuer TEXT NOT NULL, subject TEXT NOT NULL,
    ready INTEGER NOT NULL DEFAULT 0, UNIQUE(issuer, subject)
  ) STRICT;`,
  `CREATE TABLE attempts (
     hash TEXT PRIMARY KEY, state TEXT NOT NULL, nonce TEXT NOT NULL, verifier TEXT NOT NULL,
     callback TEXT NOT NULL, expires INTEGER NOT NULL
   ) STRICT;
   CREATE TABLE sessions (
     hash TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES accounts(owner), label TEXT NOT NULL,
     epoch TEXT NOT NULL, context TEXT NOT NULL UNIQUE, csrf TEXT NOT NULL, expires INTEGER NOT NULL
   ) STRICT;
   CREATE INDEX session_expiry ON sessions(expires);`,
];
export const librarySchema = [
  `CREATE TABLE library (owner TEXT PRIMARY KEY, epoch TEXT NOT NULL) STRICT;`,
  pages,
  searchIndex,
  publicationLog,
  historySchema,
];

export function transaction<T>(db: Db, body: () => T, mode: "read" | "write" = "write"): T {
  db.exec(mode === "write" ? "BEGIN IMMEDIATE" : "BEGIN");
  try {
    const result = body();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

function version(db: Db) {
  return Number(db.prepare("PRAGMA user_version").get()!.user_version);
}

export function migrate(db: Db, schema: readonly string[]) {
  if (version(db) === schema.length) return;
  transaction(db, () => {
    const from = version(db);
    ensure(from >= 0 && from <= schema.length, "unsupported");
    for (const sql of schema.slice(from)) db.exec(sql);
    db.exec("PRAGMA user_version=" + schema.length);
  });
}

export function requireTrigrams(db: Pick<Db, "exec">) {
  try {
    db.exec(
      "CREATE VIRTUAL TABLE temp.trigram_check USING fts5(value,tokenize='trigram',detail=none,columnsize=0); DROP TABLE temp.trigram_check",
    );
  } catch (cause) {
    throw new Error("SQLite with the FTS5 trigram tokenizer is required", { cause });
  }
}

export function settings(db: Db) {
  return {
    wal: db.prepare("PRAGMA journal_mode").get()!.journal_mode === "wal",
    durable: db.prepare("PRAGMA synchronous").get()!.synchronous === 2,
    foreignKeys: db.prepare("PRAGMA foreign_keys").get()!.foreign_keys === 1,
    readOnly: db.prepare("PRAGMA query_only").get()!.query_only === 1,
  };
}

export function libraryPath(root: string, owner: string) {
  ensure(/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(owner), "missing");
  return join(root, owner + ".sqlite");
}

function connect(file: string, readOnly = false) {
  const db = new DatabaseSync(file, { readOnly, timeout: 5000 });
  try {
    db.exec("PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF;");
    db.exec(readOnly ? "PRAGMA query_only=ON" : "PRAGMA journal_mode=WAL");
    const s = settings(db);
    ensure(s.wal && s.durable && s.foreignKeys, "unavailable");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function openControl(root: string) {
  mkdirSync(root, { recursive: true, mode: 0o700 });
  const db = connect(join(root, "control.sqlite"));
  try {
    requireTrigrams(db);
    migrate(db, controlSchema);
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

export function identity(db: Db) {
  const row = db.prepare("SELECT owner, epoch FROM library").get();
  ensure(row && typeof row.owner === "string" && typeof row.epoch === "string", "unavailable");
  return { owner: row.owner, epoch: row.epoch };
}

export function openLibrary(
  root: string,
  owner: string,
  mode: "create" | "write" | "read" = "write",
) {
  const file = libraryPath(root, owner);
  ensure(mode === "create" || existsSync(file), "unavailable");
  const db = connect(file, mode === "read");
  try {
    if (mode === "read") ensure(version(db) === librarySchema.length, "unsupported");
    else migrate(db, librarySchema);
    if (mode === "create") {
      db.prepare(
        "INSERT INTO library(owner,epoch) SELECT ?,? WHERE NOT EXISTS(SELECT 1 FROM library)",
      ).run(owner, randomUUID());
    }
    ensure(identity(db).owner === owner, "unavailable");
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}

// Only the control database can turn an authenticated identity into a file name.
// A failed first connection can resume provisioning. Never recreate a missing library.
export function provision(db: Db, root: string, issuer: string, subject: string) {
  db.prepare(
    "INSERT INTO accounts(owner,issuer,subject) VALUES(?,?,?) ON CONFLICT(issuer,subject) DO NOTHING",
  ).run(randomUUID(), issuer, subject);
  const { owner, ready } = db
    .prepare("SELECT owner,ready FROM accounts WHERE issuer=? AND subject=?")
    .get(issuer, subject)!;
  ensure(typeof owner === "string", "unavailable");
  const library = openLibrary(root, owner, ready ? "write" : "create");
  try {
    flush(library, true);
    if (!ready) db.prepare("UPDATE accounts SET ready=1 WHERE owner=?").run(owner);
    return identity(library);
  } finally {
    library.close();
  }
}
