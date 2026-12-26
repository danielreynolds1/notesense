import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { temporary } from "./helpers";
import { atomic, meta, openStore } from "../src/repo/store";
test("empty tenant store persists, binds parent keys, enforces durable settings and FTS", (t) => {
  const root = temporary(t);
  const db = openStore(root, "test");
  const before = meta(db);
  try {
    assert.equal(db.prepare("SELECT count(*) AS n FROM grants").get()?.n, 0);
    assert.throws(() => db.exec("INSERT INTO grants VALUES('other','x')"), /FOREIGN KEY/);
    assert.throws(
      () => db.exec("INSERT INTO items VALUES('p','x','item','v',0,'{}')"),
      /FOREIGN KEY/,
    );
    assert.throws(
      () => db.exec("INSERT INTO resources VALUES('p','r','asset',x'01','digest')"),
      /FOREIGN KEY/,
    );
    db.exec("INSERT INTO analyses VALUES('a','v')");
    assert.throws(
      () => atomic(db, () => db.exec("INSERT INTO pages VALUES('p','a','test','missing',1,'v')")),
      /FOREIGN KEY/,
    );
    assert.equal(db.prepare("SELECT count(*) AS n FROM pages").get()?.n, 0);
  } finally {
    db.close();
  }
  const second = openStore(root, "test", "read");
  try {
    assert.deepEqual(meta(second), before);
    assert.throws(() => second.exec("DELETE FROM analyses"), /readonly/);
  } finally {
    second.close();
  }
  assert.throws(() => openStore(root, "other"), { code: "forbidden" });
});
test("legacy and incomplete roots cannot be initialised or overwritten", (t) => {
  for (const file of ["control.sqlite", "private.sqlite", "INCOMPLETE", "snapshot.json"]) {
    const root = temporary(t);
    writeFileSync(join(root, file), "old");
    assert.throws(() => openStore(root, "test"));
    assert.deepEqual(readdirSync(root), [file]);
  }
});
