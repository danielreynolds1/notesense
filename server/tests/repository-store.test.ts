import test from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { temporary } from "./helpers";
import { atomic, openStore, one, meta } from "../src/repo/store";
import { isolated } from "./databases";

test("fresh PostgreSQL schema, transaction durability, restart, parentage and tenant isolation", async () => {
  const { database, drop } = await isolated();
  try {
    const db = await openStore(database, "tenant");
    const before = await meta(db);
    try {
      assert.equal((await one(db, "SELECT count(*)::int AS n FROM grants"))?.n, 0);
      assert.equal(
        (await one(db, "SELECT extname FROM pg_extension WHERE extname='pg_trgm'"))?.extname,
        "pg_trgm",
      );
      for (const sql of [
        "INSERT INTO grants VALUES('other','x')",
        "INSERT INTO items VALUES('p','x','item','v',0,'{}')",
        "INSERT INTO resources VALUES('p','r','asset','x','digest')",
      ]) {
        await assert.rejects(db.query(sql), { code: "23503" });
      }
      await db.query("INSERT INTO analyses VALUES('a','v')");
      await assert.rejects(
        atomic(db, () => db.query("INSERT INTO pages VALUES('p','a','test','missing',1,'v')")),
        { code: "23503" },
      );
      assert.equal(await one(db, "SELECT 1 FROM pages"), undefined);
    } finally {
      await db.end();
    }
    const second = await openStore(database, "tenant", "read");
    try {
      assert.deepEqual(await meta(second), before);
      await assert.rejects(second.query("DELETE FROM analyses"), { code: "25006" });
    } finally {
      await second.end();
    }
    await assert.rejects(openStore(database, "other"), { code: "forbidden" });
  } finally {
    await drop();
  }
});
test("legacy paths and occupied or incomplete databases cannot become active", async (t) => {
  const dir = temporary(t);
  writeFileSync(join(dir, "control.sqlite"), "old");
  await assert.rejects(openStore(dir, "tenant"), { code: "unsupported" });
  assert.deepEqual(readdirSync(dir), ["control.sqlite"]);
  const { database, drop } = await isolated();
  try {
    const old = new pg.Client({ connectionString: database });
    await old.connect();
    await old.query("CREATE TABLE unrelated(value text)");
    await assert.rejects(openStore(database, "tenant"), { code: "unsupported" });
    await old.query("DROP TABLE unrelated");
    await old.end();
    const incomplete = await openStore(database, "tenant", "restore");
    await incomplete.end();
    await assert.rejects(openStore(database, "tenant"), { code: "unavailable" });
  } finally {
    await drop();
  }
});

test("documented init command is repeatable with no grants or owner stores", async (t) => {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const { database, drop } = await isolated();
  const history = temporary(t);
  const tenant = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  try {
    const env = {
      ...process.env,
      NOTESENSE_DATABASE_URL: database,
      NOTESENSE_TENANT: tenant,
      NOTESENSE_HISTORY: history,
    };
    for (let i = 0; i < 2; i++) {
      const { stdout } = await promisify(execFile)(process.execPath, ["dist/src/init.js"], { env });
      assert.match(stdout, /Journal checkpoint 0/);
    }
    const db = await openStore(database, tenant, "read");
    try {
      assert.equal(await one(db, "SELECT 1 FROM grants"), undefined);
      assert.equal(await one(db, "SELECT 1 FROM pages"), undefined);
      assert.deepEqual(readdirSync(history), ["checkpoint.json"]);
    } finally {
      await db.end();
    }
  } finally {
    await drop();
  }
});
