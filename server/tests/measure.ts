import { cpus, totalmem } from "node:os";
import assert from "node:assert/strict";
import { one, rows, type Store } from "../src/repo/store";
import { indexedSql, scanSql, patternFor } from "../src/repo/search";
import { rebuildText } from "../src/repo/projection";
import {
  reader,
  openStore,
  tenant,
  seedRepository,
  replaceMarkdown,
  search,
  verifyCases,
  verifyHits,
} from "./workload";
import { percentiles, profileIndex } from "./metrics";
import { withRepository } from "./permissions";
export { profileIndex };

async function timings(db: Store, query: string, trials: number, replaced = true) {
  const v = reader("Both"),
    run = () => search(db, v, { query });
  const first = await run();
  const samples = [];
  for (let i = 0; i < trials; i++) {
    const start = performance.now();
    const result = await run();
    samples.push(performance.now() - start);
    if (query === "Dolphin" || query === "olph") verifyHits(result, replaced);
    assert.deepEqual(result.rows, first.rows);
  }
  return {
    query,
    ...percentiles(samples),
    hits: first.rows.length,
    replyBytes: Buffer.byteLength(JSON.stringify(first)),
  };
}
async function explain(db: Store, sql: string, args: unknown[]) {
  const plan = await rows(db, "EXPLAIN (ANALYZE,BUFFERS,FORMAT TEXT) " + sql, ...args);
  const lines = plan.map((r) => String(r["QUERY PLAN"]));
  assert(
    !lines.some((s) => /\b(resources|items|reports)\b/.test(s)),
    "Search must not read assets or item payloads",
  );
  return lines;
}
export async function measure(database: string, history: string) {
  const fixture = await seedRepository(database, history);
  const db = await openStore(database, tenant, "write");
  try {
    const v = reader("Both"),
      common = [v.groups, v.author.id, Number.MAX_SAFE_INTEGER, ""];
    const profile = await profileIndex(db);
    const plan = await explain(db, indexedSql, [...common, patternFor("dolphin")]);
    assert(
      plan.some((s) => s.includes("fragment_infix")),
      "GIN not used",
    );
    const recent = await explain(db, scanSql, [...common, 96, "dolphin"]);
    const four = await timings(db, "Dolphin", 100, false);
    const correction = performance.now();
    await replaceMarkdown(db, history);
    const replaceMs = performance.now() - correction;
    await verifyCases(db, true);
    const queries = [four];
    for (const q of ["Dolphin", "olph", "the", "ph", "e", "absent-search-9967", "Qz"])
      queries.push(await timings(db, q, q === "Qz" ? 3 : 50));
    let after: string | undefined;
    const deep = [];
    for (let n = 0; n < 100; n++) {
      const start = performance.now();
      const result = await search(db, v, { query: "the", ...(after && { after }) });
      deep.push(performance.now() - start);
      assert.equal(result.rows.length, 20);
      assert(result.after);
      after = result.after;
    }
    const cancelled = new Int32Array(new SharedArrayBuffer(4));
    const start = performance.now();
    const pending = search(db, v, { query: "Qz" }, cancelled);
    setTimeout(() => Atomics.store(cancelled, 0, 1), 5);
    await assert.rejects(pending, { code: "busy" });
    const cancelMs = performance.now() - start;
    const build = performance.now();
    await rebuildText(db);
    const rebuildMs = performance.now() - build;
    await verifyCases(db, true);
    const words = performance.now();
    await db.query(
      "CREATE INDEX whole ON fragments USING gin(to_tsvector('simple'::regconfig,normal))",
    );
    const wordBuildMs = performance.now() - words;
    const wholeWordBytes = (await one(db, "SELECT pg_relation_size('whole')::float8 AS bytes"))!
      .bytes;
    return {
      hardware: cpus()[0]?.model,
      ram: totalmem(),
      node: process.version,
      ...profile,
      ...fixture,
      wholeWordBytes,
      wordBuildMs,
      rebuildMs,
      replaceMs,
      queries,
      continuation: percentiles(deep),
      cancelMs,
      plan,
      recent,
    };
  } finally {
    await db.end();
  }
}
if (import.meta.main) console.log(JSON.stringify(await withRepository(measure), null, 2));
