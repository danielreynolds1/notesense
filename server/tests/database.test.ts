import assert from "node:assert/strict";
import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { renameSync, rmSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import {
  libraryPath,
  migrate,
  openControl,
  openLibrary,
  provision,
  requireTrigrams,
} from "../src/database";
import { Pool } from "../src/pool";
import { temporary } from "./helpers";

test("atomic upgrades reject an unknown schema and roll back failed steps", () => {
  const db = new DatabaseSync(":memory:");
  const one = "CREATE TABLE kept (value TEXT); INSERT INTO kept VALUES('still here')";
  migrate(db, [one]);
  assert.throws(() => migrate(db, [one, "DROP TABLE kept", "broken sql"]));
  assert.equal(db.prepare("SELECT * FROM kept").get()!.value, "still here");
  assert.throws(() => migrate(db, []), { code: "unsupported" });
  assert.equal(db.prepare("PRAGMA user_version").get()!.user_version, 1);
  assert.throws(
    () =>
      requireTrigrams({
        exec() {
          throw Error("no tokenizer");
        },
      }),
    /FTS5/,
  );
  db.close();
});
test("pooled reads, writes, idle eviction and restart preserve account isolation", async (t) => {
  const root = temporary(t);
  const pool = new Pool(root, 3, 25);
  t.after(() => pool.close());
  const config = { wal: true, durable: true, foreignKeys: true, readOnly: false };
  assert.deepEqual(await pool.control("settings"), config);
  const a = await pool.control("provision", "issuer", "A");
  const b = await pool.control("provision", "issuer", "B");
  assert.notEqual(a.owner, b.owner);
  assert.deepEqual(await pool.write(a.owner, "settings"), config);
  assert.deepEqual(await pool.read(a.owner, "settings"), { ...config, readOnly: true });
  const results = await Promise.all([
    pool.write(a.owner, "identity"),
    pool.write(b.owner, "identity"),
    pool.read(a.owner, "identity"),
    pool.write(a.owner, "identity"),
  ]);
  assert.deepEqual(results, [a, b, a, a]);
  await assert.rejects(pool.read("../control", "identity"), { code: "missing" });
  // A cached handle can keep reading a renamed inode. After idle eviction
  // opening a new connection must fail rather than create an empty file.
  await delay(120);
  const file = libraryPath(root, b.owner);
  renameSync(file, file + ".moved");
  await assert.rejects(pool.read(b.owner, "identity"), { code: "unavailable" });
  renameSync(file + ".moved", file);
  await pool.close();
  const again = new Pool(root);
  try {
    assert.deepEqual(await again.control("provision", "issuer", "A"), a);
    assert.deepEqual(await again.read(b.owner, "identity"), b);
  } finally {
    await again.close();
  }
});
test("provisioning never exposes a different or missing database", (t) => {
  const root = temporary(t);
  const control = openControl(root);
  const a = provision(control, root, "https://issuer", "A");
  const b = provision(control, root, "https://issuer", "B");
  const path = libraryPath(root, a.owner);
  rmSync(path);
  assert.throws(() => provision(control, root, "https://issuer", "A"), { code: "unavailable" });
  renameSync(libraryPath(root, b.owner), path);
  assert.throws(() => openLibrary(root, a.owner), { code: "unavailable" });
  control.close();
});

test("queued reads leave the per-owner write allowance intact and respect the global limit", async (t) => {
  const pool = new Pool(temporary(t), 2);
  t.after(() => pool.close());
  const a = await pool.control("provision", "issuer", "A");
  const b = await pool.control("provision", "issuer", "B");

  // Enqueue one burst before yielding to either worker. Two reads start,
  // leaving 30 reads and all 24 writes waiting behind them.
  const reads = Array.from({ length: 32 }, () => pool.read(a.owner, "identity"));
  const writes = Array.from({ length: 24 }, () => pool.write(a.owner, "identity"));
  const overflow = assert.rejects(pool.write(a.owner, "identity"), { code: "busy" });
  const other = pool.write(b.owner, "identity");
  const [completed, independent] = await Promise.all([
    Promise.all([...reads, ...writes]),
    other,
    overflow,
  ]);
  assert.deepEqual(completed, Array(56).fill(a));
  assert.deepEqual(independent, b);

  const burst = Array.from({ length: 130 }, () => pool.read(a.owner, "identity"));
  await assert.rejects(pool.read(b.owner, "identity"), { code: "busy" });
  await Promise.all(burst);
  assert.deepEqual(await pool.write(b.owner, "identity"), b);
});
