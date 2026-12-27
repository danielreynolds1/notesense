import { createHash } from "node:crypto";
import { mkdir, open, readFile } from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createInterface } from "node:readline";
import { join } from "node:path";
import { tracked, keys, type Table } from "./schema";
import { check } from "./contract";
import { atomic, meta, one, openStore, rows, type Store } from "./store";
import { checkpoint, durable, readEntry, reconcile, type Change, type Checkpoint } from "./journal";
import { rebuildText } from "./projection";
import { verifyData } from "./verify";

type FileSummary = { count: number; digest: string };
type Manifest = Checkpoint & {
  format: number;
  tenant: string;
  tables: Record<Table, FileSummary>;
  resources: number;
};
export type Installation = { database: string; tenant: string; history: string };
export async function trustedCheckpoint({ database, history, tenant }: Installation) {
  const db = await openStore(database, tenant, "read");
  try {
    await reconcile(db, history, true);
    return await checkpoint(history);
  } finally {
    await db.end();
  }
}
async function writeTable(db: Store, path: string, table: Table) {
  const file = await open(path, "wx", 0o600);
  const hash = createHash("sha256");
  let count = 0;
  try {
    await db.query(
      `DECLARE export_rows CURSOR FOR SELECT row_to_json(t)::text AS row FROM ${table} t`,
    );
    const batch = table === "reports" || table === "resources" ? 4 : 256;
    for (;;) {
      const part = await rows<{ row: string }>(db, "FETCH " + batch + " FROM export_rows");
      if (!part.length) break;
      const bytes = part.map((r) => r.row + "\n").join("");
      hash.update(bytes);
      await file.writeFile(bytes);
      count += part.length;
    }
    await db.query("CLOSE export_rows");
    await file.sync();
    return { count, digest: hash.digest("hex") };
  } finally {
    await file.close();
  }
}
export async function snapshot(
  settings: Installation,
  destination: string,
  started?: () => Promise<void>,
) {
  const db = await openStore(settings.database, settings.tenant, "read");
  try {
    await reconcile(db, settings.history, true);
    await mkdir(destination, { mode: 0o700 });
    const manifest = await atomic(
      db,
      async (): Promise<Manifest> => {
        const { tenant, lineage, position, tip } = await meta(db);
        await started?.();
        const tables = {} as Record<Table, FileSummary>;
        for (const table of tracked)
          tables[table] = await writeTable(db, join(destination, table + ".jsonl"), table);
        const missing = await one(
          db,
          `SELECT 1 FROM reports r WHERE
       (SELECT count(*) FROM resources f WHERE f.page=r.page AND f.revision=r.id)
       <> 1+jsonb_array_length(r.descriptor->'images') LIMIT 1`,
        );
        check(!missing, "unavailable");
        return {
          format: 1,
          tenant,
          lineage,
          position,
          tip,
          tables,
          resources: tables.resources.count,
        };
      },
      "read",
    );
    if (manifest.position)
      check(
        (await readEntry(settings.history, manifest.position)).digest === manifest.tip,
        "unavailable",
      );
    // This file is the completion marker. Each resource row includes a digest
    // and its owning page/revision, covered by the manifest's file digest.
    await durable(destination, "manifest.json", JSON.stringify(manifest));
    return { position: manifest.position, resources: manifest.resources };
  } finally {
    await db.end();
  }
}
async function loadTable(db: Store, dir: string, table: Table, summary: FileSummary) {
  const stream = createReadStream(join(dir, table + ".jsonl"));
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  const hash = createHash("sha256");
  let batch: string[] = [],
    count = 0,
    bytes = 0;
  const save = async () => {
    await db.query(
      `INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(null::${table},$1)`,
      ["[" + batch.join(",") + "]"],
    );
    batch = [];
    bytes = 0;
  };
  try {
    for await (const line of lines) {
      count++;
      hash.update(line + "\n");
      bytes += line.length;
      batch.push(line);
      if (bytes > 2_000_000 || batch.length >= 500) await save();
    }
    if (batch.length) await save();
    check(count === summary.count && hash.digest("hex") === summary.digest, "unavailable");
  } finally {
    lines.close();
    stream.destroy();
  }
}
// Names in replay SQL come exclusively from the fixed schema or PostgreSQL's
// own column metadata. All recovered values are bound parameters.
async function replay(db: Store, changes: Change[]) {
  const statements = new Map<string, string>();
  for (const change of changes) {
    const { table_name: table, removed, entry } = change;
    check(Object.hasOwn(keys, table), "unavailable");
    const operation = table + ":" + removed;
    let sql = statements.get(operation);
    if (!sql) {
      const ids: readonly string[] = keys[table];
      if (removed) {
        sql = `DELETE FROM ${table} t USING jsonb_populate_record(null::${table},$1) r WHERE ${ids.map((k) => "t." + k + "=r." + k).join(" AND ")}`;
      } else {
        const columns = (await db.query("SELECT * FROM " + table + " LIMIT 0")).fields
          .map((f) => f.name)
          .filter((k) => !ids.includes(k));
        const update = columns.length
          ? "UPDATE SET " + columns.map((k) => k + "=excluded." + k).join(",")
          : "NOTHING";
        sql = `INSERT INTO ${table} SELECT * FROM jsonb_populate_record(null::${table},$1) ON CONFLICT(${ids.join(",")}) DO ${update}`;
      }
      statements.set(operation, sql);
    }
    await db.query(sql, [entry]);
  }
}
function sameCheckpoint(a: Checkpoint, b: Checkpoint) {
  check(a.lineage === b.lineage && a.position === b.position && a.tip === b.tip, "unavailable");
}
export async function recover(settings: Installation, dir: string, trusted: Checkpoint) {
  const { database, tenant, history } = settings;
  const manifest: Manifest = JSON.parse(await readFile(join(dir, "manifest.json"), "utf8"));
  check(
    manifest.format === 1 &&
      manifest.tenant === tenant &&
      manifest.lineage === trusted.lineage &&
      Number.isSafeInteger(manifest.position) &&
      manifest.position >= 0 &&
      manifest.position <= trusted.position,
    "unavailable",
  );
  sameCheckpoint(await checkpoint(history), trusted);
  const db = await openStore(database, tenant, "restore");
  try {
    await atomic(db, async () => {
      for (const table of tracked) await loadTable(db, dir, table, manifest.tables[table]);
      let tip = manifest.tip;
      if (manifest.position)
        check((await readEntry(history, manifest.position)).digest === tip, "unavailable");
      else check(tip === "", "unavailable");
      for (let i = manifest.position + 1; i <= trusted.position; i++) {
        const entry = await readEntry(history, i);
        check(entry.previous === tip, "unavailable");
        await replay(db, JSON.parse(entry.record));
        tip = entry.digest;
      }
      check(tip === trusted.tip, "unavailable");
      for (const [table, column] of [
        ["events", "sequence"],
        ["audit", "id"],
      ]) {
        await db.query(
          `SELECT setval(pg_get_serial_sequence('${table}','${column}'),coalesce(max(${column}),0)+1,false) FROM ${table}`,
        );
      }
      await db.query("DELETE FROM receipts");
      await db.query("UPDATE repository SET lineage=$1,position=$2,tip=$3", [
        trusted.lineage,
        trusted.position,
        trusted.tip,
      ]);
    });
    // Plan the validation and first authorised searches against the loaded
    // cardinalities, even before autovacuum has visited this fresh database.
    await db.query("ANALYZE " + tracked.join(","));
    await verifyData(db);
    await rebuildText(db);
    sameCheckpoint(await checkpoint(history), trusted);
    await db.query("UPDATE repository SET ready=true");
    return { position: trusted.position, replayed: trusted.position - manifest.position };
  } finally {
    await db.end();
  }
}
