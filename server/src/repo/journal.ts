import { randomUUID } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import { atomic, digest, meta, one, rows, type Meta, type Store } from "./store";
import { check } from "./contract";
import type { Table } from "./schema";

export type Checkpoint = Pick<Meta, "lineage" | "position" | "tip">;
export type Entry = { position: number; previous: string; digest: string; record: string };
export type Change = { table_name: Table; removed: boolean; entry: Record<string, unknown> };
export type Receipt = { actor: string; epoch: string; mutation: string; request: unknown };
export const recordName = (position: number) => String(position).padStart(16, "0") + ".json";
export const chain = (previous: string, position: number, record: string) =>
  digest(JSON.stringify([previous, position, digest(record)]));
export async function checkpoint(history: string): Promise<Checkpoint> {
  const state = JSON.parse(await readFile(join(history, "checkpoint.json"), "utf8"));
  check(
    typeof state.lineage === "string" &&
      typeof state.tip === "string" &&
      Number.isSafeInteger(state.position) &&
      state.position >= 0,
    "unavailable",
  );
  return state;
}
export async function durable(directory: string, name: string, body: string) {
  const temp = join(directory, "." + randomUUID() + ".tmp");
  try {
    const file = await open(temp, "wx", 0o600);
    try {
      await file.writeFile(body);
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(temp, join(directory, name));
    const dir = await open(directory, "r");
    try {
      await dir.sync();
    } finally {
      await dir.close();
    }
  } finally {
    await rm(temp, { force: true });
  }
}
export async function readEntry(history: string, position: number): Promise<Entry> {
  const entry: Entry = JSON.parse(await readFile(join(history, recordName(position)), "utf8"));
  check(
    entry.position === position && entry.digest === chain(entry.previous, position, entry.record),
    "unavailable",
  );
  return entry;
}
// The lock spans the PostgreSQL commit and the separate durable journal
// checkpoint. A new writer first drains a predecessor's unacknowledged entry.
async function exclusive<T>(db: Store, run: () => Promise<T>) {
  await db.query("SELECT pg_advisory_lock(372010,2)");
  try {
    return await run();
  } finally {
    await db.query("SELECT pg_advisory_unlock(372010,2)");
  }
}
async function flush(db: Store, history: string, readOnly = false) {
  const state = await meta(db);
  if (!readOnly && state.position === 0) {
    await mkdir(history, { recursive: true, mode: 0o700 });
    const files = await readdir(history);
    if (files.length === 0)
      await durable(
        history,
        "checkpoint.json",
        JSON.stringify({ lineage: state.lineage, position: 0, tip: "" }),
      );
  }
  let cursor = await checkpoint(history);
  check(cursor.lineage === state.lineage, "unavailable");
  const pending = await rows<Entry>(
    db,
    "SELECT position::float8 AS position,previous,digest,record FROM outbox ORDER BY position",
  );
  check(!readOnly || !pending.length, "unavailable");
  for (const e of pending) {
    check(chain(e.previous, e.position, e.record) === e.digest, "unavailable");
    if (cursor.position === e.position) {
      const prior = await readEntry(history, e.position);
      check(cursor.tip === e.digest && prior.digest === e.digest, "unavailable");
    } else {
      check(e.position === cursor.position + 1 && cursor.tip === e.previous, "unavailable");
      await durable(history, recordName(e.position), JSON.stringify(e));
      cursor = { lineage: state.lineage, position: e.position, tip: e.digest };
      await durable(history, "checkpoint.json", JSON.stringify(cursor));
    }
  }
  check(cursor.position === state.position && cursor.tip === state.tip, "unavailable");
  if (pending.length) await db.query("DELETE FROM outbox WHERE position<=$1", [state.position]);
}
export function reconcile(db: Store, history: string, readOnly = false) {
  return exclusive(db, () => flush(db, history, readOnly));
}
export async function commit<T>(
  db: Store,
  history: string,
  key: Receipt,
  authorise: () => Promise<unknown>,
  apply: () => Promise<T>,
) {
  return exclusive(db, async () => {
    await flush(db, history);
    const hash = digest(JSON.stringify(key.request));
    const result = await atomic(db, async () => {
      const state = await meta(db);
      await authorise();
      check(state.ready && state.epoch === key.epoch, "epoch");
      const params = [key.actor, key.epoch, key.mutation];
      const row = await one(
        db,
        "SELECT request,result FROM receipts WHERE actor=$1 AND epoch=$2 AND mutation=$3",
        ...params,
      );
      if (row) {
        check(row.request === hash, "replay");
        return row.result as T;
      }
      await db.query(`CREATE TEMP TABLE IF NOT EXISTS changes(
       ordinal bigint GENERATED ALWAYS AS IDENTITY,table_name text,removed boolean,entry jsonb
     ) ON COMMIT DELETE ROWS;
     SET LOCAL notesense.journal='on'`);
      const value = await apply();
      await db.query("INSERT INTO receipts VALUES($1,$2,$3,$4,$5)", [
        ...params,
        hash,
        JSON.stringify(value),
      ]);
      const data = await one(
        db,
        "SELECT jsonb_agg(to_jsonb(c)-'ordinal' ORDER BY ordinal)::text AS record FROM pg_temp.changes c",
      );
      const position = state.position + 1,
        record = String(data!.record),
        tip = chain(state.tip, position, record);
      await db.query("INSERT INTO outbox VALUES($1,$2,$3,$4)", [position, state.tip, tip, record]);
      await db.query("UPDATE repository SET position=$1,tip=$2", [position, tip]);
      return value;
    });
    await flush(db, history);
    return result;
  });
}
export async function changed(db: Store, page: string, viewer: string, now: number) {
  const stamp = randomUUID();
  if (viewer)
    await db.query(
      `INSERT INTO personal VALUES($1,$2,$3,$4) ON CONFLICT(page,author) DO UPDATE
  SET edited_at=excluded.edited_at,version=excluded.version`,
      [page, viewer, now, stamp],
    );
  else await db.query("UPDATE pages SET edited_at=$2,version=$3 WHERE id=$1", [page, now, stamp]);
  const result = await db.query(
    "INSERT INTO events(analysis,page,viewer,stamp) SELECT analysis,id,$2,$3 FROM pages WHERE id=$1",
    [page, viewer, stamp],
  );
  check(result.rowCount === 1, "missing");
}
