import type { Db } from "../src/database";

export function size(db: Db, name: string) {
  return Number(
    db.prepare("SELECT sum(pgsize) AS bytes FROM dbstat WHERE name GLOB ?").get(name + "_*")!.bytes,
  );
}

export function percentiles(values: number[]) {
  values.sort((a, b) => a - b);
  const rank = (p: number) => Number(values[Math.ceil(values.length * p) - 1]!.toFixed(3));
  return { trials: values.length, p50: rank(0.5), p95: rank(0.95), p99: rank(0.99) };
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
