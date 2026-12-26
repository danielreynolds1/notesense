import assert from "node:assert/strict";
import test from "node:test";
import { temporary } from "./helpers";
import { openStore, meta } from "../src/repo/store";
import { commit, reconcile, checkpoint, openJournal } from "../src/repo/journal";
test("rollback leaves no partial state, receipt or recovery record", (t) => {
  const root = temporary(t),
    history = temporary(t),
    db = openStore(root, "tenant");
  try {
    const key = { actor: "operator", epoch: meta(db).epoch, mutation: "a", request: { name: "x" } };
    assert.throws(
      () =>
        commit(
          db,
          history,
          key,
          () => {},
          () => {
            db.exec("INSERT INTO analyses VALUES('a','v')");
            throw new Error("interrupted");
          },
        ),
      /interrupted/,
    );
    for (const table of ["analyses", "receipts", "outbox"])
      assert(!db.prepare("SELECT * FROM " + table).get());
    const result = commit(
      db,
      history,
      key,
      () => {},
      () => {
        db.exec("INSERT INTO analyses VALUES('a','v')");
        return 12;
      },
    );
    assert.equal(result, 12);
    let checked = 0;
    assert.equal(
      commit(
        db,
        history,
        key,
        () => {
          checked++;
        },
        () => 0,
      ),
      12,
    );
    assert.equal(checked, 1);
    assert.throws(
      () =>
        commit(
          db,
          history,
          { ...key, request: {} },
          () => {},
          () => 0,
        ),
      { code: "replay" },
    );
    assert.equal(meta(db).position, 1);
  } finally {
    db.close();
  }
});
test("a journal failure fences later writes, then restart drains the outbox exactly once", (t) => {
  const root = temporary(t),
    history = temporary(t);
  let db = openStore(root, "test");
  const key = { actor: "operator", epoch: meta(db).epoch, mutation: "a", request: { name: "x" } };
  reconcile(db, history);
  const log = openJournal(history, meta(db), true);
  try {
    log.exec(
      "CREATE TRIGGER interrupt BEFORE INSERT ON history BEGIN SELECT RAISE(ABORT,'offline'); END;",
    );
    const run = () =>
      commit(
        db,
        history,
        key,
        () => {},
        () => {
          db.exec("INSERT INTO analyses VALUES('a','v')");
          return "ack";
        },
      );
    assert.throws(run, /offline/);
    assert.throws(
      () =>
        commit(
          db,
          history,
          { ...key, mutation: "b" },
          () => {},
          () => 42,
        ),
      /offline/,
    );
    assert.equal(checkpoint(log).position, 0);
    assert.equal(meta(db).position, 1);
    db.close();
    db = openStore(root, "test");
    log.exec("DROP TRIGGER interrupt");
    reconcile(db, history);
    assert.equal(run(), "ack");
    assert.equal(checkpoint(log).position, 1);
    assert.equal(log.prepare("SELECT count(*) AS n FROM history").get()?.n, 1);
  } finally {
    db.close();
    log.close();
  }
});
