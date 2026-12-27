import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { temporary } from "./helpers";
import { openStore, meta, one } from "../src/repo/store";
import { commit, reconcile, checkpoint, readEntry, recordName } from "../src/repo/journal";
import { isolated } from "./databases";
test("rollback leaves no partial state, receipt, or recovery record", async (t) => {
  const history = temporary(t),
    { database, drop } = await isolated();
  const db = await openStore(database, "tenant");
  try {
    const key = {
      actor: "operator",
      epoch: (await meta(db)).epoch,
      mutation: "a",
      request: { name: "x" },
    };
    const grant = async () => {};
    await assert.rejects(
      commit(db, history, key, grant, async () => {
        await db.query("INSERT INTO analyses VALUES('a','v')");
        throw new Error("interrupted");
      }),
      /interrupted/,
    );
    for (const table of ["analyses", "receipts", "outbox"])
      assert(!(await one(db, "SELECT 1 FROM " + table)));
    assert.equal(
      await commit(db, history, key, grant, async () => {
        await db.query("INSERT INTO analyses VALUES('a','v')");
        return 12;
      }),
      12,
    );
    let checked = 0;
    assert.equal(
      await commit(
        db,
        history,
        key,
        async () => checked++,
        async () => 0,
      ),
      12,
    );
    assert.equal(checked, 1);
    await assert.rejects(
      commit(db, history, { ...key, request: {} }, grant, async () => 0),
      { code: "replay" },
    );
    assert.equal((await meta(db)).position, 1);
    const entry = await readEntry(history, 1);
    assert.deepEqual(
      JSON.parse(entry.record).map((r: { table_name: string }) => r.table_name),
      ["analyses", "receipts"],
    );
  } finally {
    await db.end();
    await drop();
  }
});
test("journal failure blocks acknowledgement and later writes until restart drains the outbox", async (t) => {
  const history = temporary(t),
    { database, drop } = await isolated();
  let db = await openStore(database, "tenant");
  try {
    const key = { actor: "operator", epoch: (await meta(db)).epoch, mutation: "a", request: {} };
    await reconcile(db, history);
    const blocked = join(history, recordName(1));
    await mkdir(blocked);
    const save = () =>
      commit(
        db,
        history,
        key,
        async () => {},
        async () => {
          await db.query("INSERT INTO analyses VALUES('a','v')");
          return "ack";
        },
      );
    await assert.rejects(save());
    await assert.rejects(
      commit(
        db,
        history,
        { ...key, mutation: "b" },
        async () => {},
        async () => 42,
      ),
    );
    assert.equal((await checkpoint(history)).position, 0);
    assert.equal((await meta(db)).position, 1);
    await db.end();
    db = await openStore(database, "tenant");
    await assert.rejects(reconcile(db, history, true));
    await rm(blocked, { recursive: true });
    await reconcile(db, history);
    assert.equal(await save(), "ack");
    assert.equal((await checkpoint(history)).position, 1);
    assert(!(await one(db, "SELECT 1 FROM outbox")));
  } finally {
    await db.end();
    await drop();
  }
});
