import { DatabaseSync } from "node:sqlite";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { check, id } from "./contract";
import { schema } from "./schema";

export type Store = DatabaseSync;
export type Meta = {
  tenant: string;
  epoch: string;
  lineage: string;
  position: number;
  tip: string;
};
export const digest = (data: string | Uint8Array) =>
  createHash("sha256").update(data).digest("hex");

export function atomic<T>(db: Store, run: () => T, mode: "read" | "write" = "write") {
  db.exec(mode === "write" ? "BEGIN IMMEDIATE" : "BEGIN");
  try {
    const result = run();
    check(!(result instanceof Promise), "unavailable");
    db.exec("COMMIT");
    return result;
  } catch (e) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw e;
  }
}
export function meta(db: Store) {
  const row = db
    .prepare("SELECT tenant,epoch,lineage,position,tip FROM repository WHERE singleton=1")
    .get();
  check(row, "unavailable");
  return row as Meta;
}

export function openStore(
  root: string,
  tenant: string,
  mode: "init" | "write" | "read" | "restore" = "init",
) {
  const file = join(root, "repository.sqlite");
  id(tenant);
  if (mode !== "restore")
    check(
      !existsSync(join(root, "INCOMPLETE")) && !existsSync(join(root, "snapshot.json")),
      "unavailable",
    );
  if (mode === "init") mkdirSync(root, { recursive: true, mode: 0o700 });
  const fresh = !existsSync(file);
  check(!fresh || mode === "init", "unavailable");
  const files = readdirSync(root);
  check(
    !files.some(
      (f) => f === "control.sqlite" || (f.endsWith(".sqlite") && f !== "repository.sqlite"),
    ),
    "unsupported",
  );
  check(!fresh || files.length === 0, "unsupported");
  const db = new DatabaseSync(file, { readOnly: mode === "read", timeout: 5000 });
  try {
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL; PRAGMA trusted_schema=OFF; PRAGMA temp_store=MEMORY;",
    );
    db.exec(mode === "read" ? "PRAGMA query_only=ON" : "PRAGMA journal_mode=WAL");
    check(
      db.prepare("PRAGMA journal_mode").get()?.journal_mode === "wal" &&
        db.prepare("PRAGMA synchronous").get()?.synchronous === 2 &&
        db.prepare("PRAGMA foreign_keys").get()?.foreign_keys === 1,
      "unavailable",
    );
    if (fresh)
      atomic(db, () => {
        db.exec(schema);
        db.prepare("INSERT INTO repository(singleton,tenant,epoch,lineage) VALUES(1,?,?,?)").run(
          tenant,
          randomUUID(),
          randomUUID(),
        );
        db.exec("PRAGMA user_version=1");
      });
    check(db.prepare("PRAGMA user_version").get()?.user_version === 1, "unsupported");
    check(meta(db).tenant === tenant, "forbidden");
    db.prepare("SELECT rowid FROM lookup WHERE lookup MATCH 'abc' LIMIT 1").get();
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}
