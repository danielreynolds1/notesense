import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { cpus, tmpdir, totalmem } from "node:os";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";
import type { Matches, Result } from "../../web/src/sync/protocol";
import { openLibrary } from "../src/database";
import { issuer, login, service } from "./connected";
import { request, type User } from "./isolation";
import { percentiles, profileIndex } from "./metrics";
import { expected, seedLibrary, verifyCases } from "./workload";

const hits = expected.map(([id, field]) => [
  id,
  field,
  field === "worksheet" ? "first" : undefined,
]);

// Exercise authentication, the queues, SQLite and serialisation independently
// of network and browser latency. Each session has one request in flight.
async function find(app: FastifyInstance, session: User) {
  const start = performance.now();
  const res = await request(app, session, {
    method: "POST",
    url: "/api/v1/search",
    payload: { query: "Dolphin" },
  });
  const elapsed = performance.now() - start;
  assert.equal(res.statusCode, 200, res.body);
  const { rows, after } = res.json<Matches>();
  assert.equal(after, null);
  assert.deepEqual(
    rows.map((r) => [r.id, r.field, r.edition]),
    hits,
  );
  return elapsed;
}

async function measure(
  app: FastifyInstance,
  sessions: User[],
  writer?: { session: User; version: string },
) {
  const times: number[] = [],
    writes: number[] = [];
  const warmup = 10,
    trials = 100;
  await Promise.all(
    sessions.map(async (s) => {
      for (let i = 0; i < warmup; i++) await find(app, s);
    }),
  );
  const start = performance.now();
  let running = true;
  const reads = Promise.all(
    sessions.map(async (s) => {
      for (let i = 0; i < trials; i++) times.push(await find(app, s));
    }),
  ).finally(() => {
    running = false;
  });
  async function publish() {
    if (!writer) return;
    let base = writer.version;
    while (running) {
      const before = performance.now();
      const res = await request(app, writer.session, {
        method: "PATCH",
        url: "/api/v1/pages/p00001",
        headers: {
          "x-epoch": writer.session.account.epoch,
          "x-mutation": randomUUID(),
          "if-match": '"' + base + '"',
        },
        payload: { formatVersion: 1, title: "Class update " + writes.length, layers: [] },
      });
      writes.push(performance.now() - before);
      assert.equal(res.statusCode, 200, res.body);
      const { version } = res.json<Result>();
      assert.ok(version && version !== base);
      base = version;
    }
  }
  await Promise.all([reads, publish()]);
  const elapsed = performance.now() - start;
  assert.equal(times.length, trials * sessions.length);
  if (writer) assert.ok(writes.length >= 10);
  return {
    readers: sessions.length,
    warmup,
    searchesPerSecond: Math.round((times.length * 1000) / elapsed),
    searchMs: percentiles(times),
    writeMs: writer ? percentiles(writes) : null,
  };
}

async function run(root: string) {
  const idp = await issuer();
  const app = service(root, idp);
  try {
    const writer = await login(app);
    const { owner } = writer.account;
    const { seed, active, words } = await seedLibrary(root, owner);
    const db = openLibrary(root, owner);
    try {
      const info = profileIndex(db);
      const sessions: User[] = [];
      for (let i = 0; i < 32; i++) sessions.push(await login(app));
      assert.ok(sessions.every((s) => s.account.owner === owner));
      assert.equal(new Set([...sessions, writer].map((s) => s.account.context)).size, 33);
      const results = [];
      for (const n of [1, 8, 32]) results.push(await measure(app, sessions.slice(0, n)));
      const version = db.prepare("SELECT version FROM pages WHERE id='p00001'").get()!.version;
      assert.ok(typeof version === "string");
      results.push(await measure(app, sessions, { session: writer, version }));
      verifyCases(db, false);
      console.log(
        JSON.stringify(
          {
            hardware: cpus()[0]?.model,
            ram: totalmem(),
            node: process.version,
            seed,
            active,
            words,
            ...info,
            results,
          },
          null,
          2,
        ),
      );
    } finally {
      db.close();
    }
  } finally {
    await app.close();
    await idp.close();
  }
}

const root = mkdtempSync(join(tmpdir(), "notesense-readers-"));
try {
  await run(root);
} finally {
  rmSync(root, { recursive: true, force: true });
}
