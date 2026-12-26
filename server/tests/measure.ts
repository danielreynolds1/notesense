import { constants } from "node:sqlite";
import { cpus, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { openLibrary, type Db } from "../src/database";
import { rebuildIndex } from "../src/projection";
import { indexedSql, search, trigrams } from "../src/search";
import { seedLibrary, replaceMarkdown, verifyCases } from "./workload";

function size(db: Db, name: string) {
  return Number(
    db.prepare("SELECT sum(pgsize) AS bytes FROM dbstat WHERE name GLOB ?").get(name + "_*")!.bytes,
  );
}

function percentiles(values: number[]) {
  values.sort((a, b) => a - b);
  const rank = (p: number) => Number(values[Math.ceil(values.length * p) - 1]!.toFixed(3));
  return { trials: values.length, p50: rank(0.5), p95: rank(0.95), p99: rank(0.99) };
}

function diskBytes() {
  if (process.platform === "linux")
    return Number(readFileSync("/proc/self/io", "utf8").match(/read_bytes: (\d+)/)?.[1]);
  if (process.platform !== "darwin") return null;
  // Darwin rusage_info_v2 has 16 UUID bytes followed by 16 counters
  // before the disk I/O byte counts. Sample the parent benchmark process.
  return Number(
    execFileSync(
      "python3",
      [
        "-c",
        [
          "import ctypes, os",
          "buf=(ctypes.c_uint64*20)()",
          "assert ctypes.CDLL(None).proc_pid_rusage(os.getppid(),2,ctypes.byref(buf))==0",
          "print(buf[18])",
        ].join("\n"),
      ],
      { encoding: "utf8" },
    ),
  );
}

function timings(db: Db, query: string) {
  const tables = new Set<string>();
  db.setAuthorizer((action, table) => {
    if (action === constants.SQLITE_READ && table) tables.add(table);
    return constants.SQLITE_OK;
  });
  const expected = search(db, { query });
  db.setAuthorizer(null);
  for (const table of ["resources", "parts", "anchors", "revisions", "editions", "items"])
    assert(!tables.has(table), table);
  const values = [];
  for (let i = 0; i < 10; i++) search(db, { query });
  const start = diskBytes();
  for (let i = 0; i < 200; i++) {
    const before = performance.now();
    const result = search(db, { query });
    values.push(performance.now() - before);
    assert.deepEqual(result, expected);
  }
  const end = diskBytes();
  return {
    query,
    ...percentiles(values),
    hits: expected.rows.length,
    replyBytes: Buffer.byteLength(JSON.stringify(expected)),
    diskReadBytes: start === null || end === null ? null : end - start,
    tables: [...tables].sort(),
  };
}

export function profileIndex(db: Db) {
  db.exec("INSERT INTO lookup(lookup) VALUES('optimize'); PRAGMA wal_checkpoint(TRUNCATE)");
  const indexBytes = size(db, "lookup");
  const dbBytes = Number(
    db.prepare("SELECT page_size*page_count n FROM pragma_page_size(),pragma_page_count()").get()!
      .n,
  );
  return { dbBytes, indexBytes, sqlite: db.prepare("SELECT sqlite_version() AS v").get()!.v };
}

// Only run after the measurements in a disposable database.
export function compareIndex(db: Db) {
  const start = performance.now();
  rebuildIndex(db);
  const rebuildMs = performance.now() - start;
  verifyCases(db, true);
  db.exec(`CREATE VIRTUAL TABLE whole USING fts5(normal, content='fragments',content_rowid='id',
      tokenize='unicode61 remove_diacritics 0',detail=none,columnsize=0);
      INSERT INTO whole(whole) VALUES('rebuild'); INSERT INTO whole(whole) VALUES('optimize')`);
  return { rebuildMs, wholeWordBytes: size(db, "whole") };
}

export async function measure(root: string, fixture: Awaited<ReturnType<typeof seedLibrary>>) {
  const db = openLibrary(root, fixture.owner);
  try {
    const { dbBytes, indexBytes, sqlite } = profileIndex(db);
    const plan = db
      .prepare("EXPLAIN QUERY PLAN " + indexedSql)
      .all(trigrams("dolphin"), "dolphin", Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER, "", 21)
      .map((r) => r.detail);

    const four = timings(db, "Dolphin");
    const replaceStart = performance.now();
    await replaceMarkdown(db);
    const replaceMs = performance.now() - replaceStart;
    verifyCases(db, true);
    const three = timings(db, "Dolphin"),
      inside = timings(db, "olph"),
      common = timings(db, "the");
    const { wholeWordBytes, rebuildMs } = compareIndex(db);
    return {
      hardware: cpus()[0]?.model,
      ram: totalmem(),
      node: process.version,
      sqlite,
      ...fixture,
      dbBytes,
      indexBytes,
      wholeWordBytes,
      rebuildMs,
      replaceMs,
      four,
      three,
      inside,
      common,
      plan,
    };
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  const root = mkdtempSync(join(tmpdir(), "notesense-measure-"));
  try {
    const fixture = await seedLibrary(root);
    console.log(JSON.stringify(await measure(root, fixture), null, 2));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
