import { createHash, randomUUID } from "node:crypto";
import pg, { type ClientBase } from "pg";
import { check, id } from "./contract";
import { schema } from "./schema";

export type Store = ClientBase;
export type Meta = {
  tenant: string;
  epoch: string;
  lineage: string;
  position: number;
  tip: string;
  ready: boolean;
};
export const digest = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");
export function config(database: string) {
  check(/^postgres(ql)?:\/\//.test(database), "unsupported");
  const url = new URL(database);
  check(
    url.pathname.length > 1 && !["/postgres", "/template0", "/template1"].includes(url.pathname),
    "unsupported",
  );
  return {
    connectionString: database,
    connectionTimeoutMillis: 5000,
    application_name: "notesense",
    options: "-c search_path=public,pg_catalog -c synchronous_commit=on -c bytea_output=hex",
  };
}
export async function rows<T = pg.QueryResultRow>(
  db: Store,
  sql: string,
  ...params: unknown[]
): Promise<T[]> {
  return (await db.query(sql, params)).rows as T[];
}
export async function one<T = pg.QueryResultRow>(
  db: Store,
  sql: string,
  ...params: unknown[]
): Promise<T | undefined> {
  return (await rows<T>(db, sql, ...params))[0];
}
export async function meta(db: Store): Promise<Meta> {
  const row = await one<Meta>(
    db,
    "SELECT tenant,epoch,lineage,position::float8 AS position,tip,ready FROM repository WHERE singleton AND schema_version=1",
  );
  check(row && Number.isSafeInteger(row.position), "unavailable");
  return row;
}
export async function atomic<T>(db: Store, fn: () => Promise<T>, mode: "read" | "write" = "write") {
  await db.query(mode === "read" ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
  try {
    const result = await fn();
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}
export async function initialise(db: Store, tenant: string, restore = false) {
  id(tenant);
  await atomic(db, async () => {
    await db.query("SELECT pg_advisory_xact_lock(372010,1)");
    const exists = await one(db, "SELECT to_regclass('public.repository') AS repository");
    check(!restore || !exists?.repository, "unsupported");
    if (!exists?.repository) {
      const occupied = await one(
        db,
        "SELECT 1 FROM pg_catalog.pg_tables WHERE schemaname NOT IN ('pg_catalog','information_schema') LIMIT 1",
      );
      check(!occupied, "unsupported");
      await db.query(schema);
      await db.query("INSERT INTO repository(tenant,epoch,lineage,ready) VALUES($1,$2,$3,$4)", [
        tenant,
        randomUUID(),
        randomUUID(),
        !restore,
      ]);
    }
  });
  await validateStore(db, tenant, restore);
}
export async function validateStore(db: Store, tenant: string, restore = false) {
  const state = await meta(db);
  check(state.tenant === tenant, "forbidden");
  check(state.ready !== restore, "unavailable");
  const health = await one(
    db,
    `SELECT current_setting('fsync')='on' AND current_setting('synchronous_commit')='on'
   AND current_setting('full_page_writes')='on' AND current_setting('wal_level') IN ('replica','logical')
   AND current_setting('server_encoding')='UTF8'
   AND EXISTS(SELECT 1 FROM pg_extension WHERE extname='pg_trgm')
   AND EXISTS(SELECT 1 FROM pg_index WHERE indexrelid='fragment_infix'::regclass AND indisvalid) AS ok`,
  );
  check(health?.ok, "unavailable");
  return state;
}
export async function openStore(
  database: string,
  tenant: string,
  mode: "init" | "write" | "read" | "restore" = "init",
) {
  const db = new pg.Client(config(database));
  await db.connect();
  try {
    if (mode === "init" || mode === "restore") await initialise(db, tenant, mode === "restore");
    else await validateStore(db, tenant);
    if (mode === "read") await db.query("SET default_transaction_read_only=on");
    return db;
  } catch (e) {
    await db.end();
    throw e;
  }
}
