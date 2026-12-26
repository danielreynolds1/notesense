import { test } from "node:test";
import assert from "node:assert/strict";
import { preconditions } from "../../web/src/sync/protocol";
import { openLibrary } from "../src/database";
import { readPage } from "../src/pages";
import { publish } from "../src/publication";
import { checkIndex } from "../src/projection";
import { library } from "./pages";
import { temporary } from "./helpers";
import { create, white, write } from "./writes";
import { issuer, service, login } from "./connected";
import { foreign, isolated, request } from "./isolation";

test("no partial head, fragments, objects, event or receipt after injected failures", async (t) => {
  const root = temporary(t);
  const { db, epoch, owner } = library(root);
  const reader = openLibrary(root, owner, "read");
  try {
    const original = await publish(db, write(epoch, "white", null, white("Before")), 1);
    const update = write(epoch, "white", original.version, {
      formatVersion: 1,
      title: "After",
      layers: [],
    });
    const fail = (table: string) =>
      db.exec(
        "CREATE TEMP TRIGGER fail BEFORE INSERT ON " +
          table +
          " BEGIN SELECT raise(ABORT,'test failure'); END",
      );
    const creation = await create(db, epoch);
    for (const table of ["revisions", "fragments", "receipts"]) {
      fail(table);
      await assert.rejects(publish(db, creation, 2), /test failure/);
      assert.throws(() => readPage(reader, "page"), { code: "missing" });
      assert.equal(
        reader.prepare("SELECT count(*) AS n FROM resources WHERE published IS NOT NULL").get()!.n,
        0,
      );
      assert.equal(reader.prepare("SELECT count(*) AS n FROM events").get()!.n, 1);
      db.exec("DROP TRIGGER fail");
      checkIndex(db);
    }
    fail("receipts");
    await assert.rejects(publish(db, update, 3), /test failure/);
    assert.equal(readPage(reader, "white").head.title, "Before");
    db.exec("DROP TRIGGER fail");
    await publish(db, creation, 4);
    await publish(db, update, 5);
    assert.equal(readPage(reader, "white").head.title, "After");
  } finally {
    reader.close();
    db.close();
  }
  const next = openLibrary(root, owner);
  try {
    assert.equal(readPage(next, "page").manifest.page.background.length, 1);
    assert.equal(
      next.prepare("SELECT count(*) AS n FROM lookup WHERE lookup MATCH 'dol'").get()!.n,
      1,
    );
    assert.equal(next.prepare("SELECT count(*) AS n FROM receipts").get()!.n, 3);
    checkIndex(next);
  } finally {
    next.close();
  }
});

test("a receipt survives restart, consumed uploads and an intervening write", async (t) => {
  const root = temporary(t);
  const { db, epoch, owner } = library(root);
  const first = await create(db, epoch);
  const a = await publish(db, first, 1);
  const b = await publish(
    db,
    write(epoch, a.id, a.version, { formatVersion: 2, title: "New", layers: [] }),
    2,
  );
  db.close();
  const next = openLibrary(root, owner);
  try {
    assert.deepEqual(await publish(next, first, 3), a);
    assert.equal(readPage(next, a.id).head.version, b.version);
    for (const modified of [
      { ...first, patch: { ...first.patch!, title: "Other" } },
      { ...first, command: { ...first.command, id: "other" } },
    ]) {
      await assert.rejects(publish(next, modified, 3), { code: "replay" });
    }
    await assert.rejects(
      publish(next, { ...first, command: { ...first.command, epoch: "obsolete" } }, 3),
      { code: "epoch" },
    );
    for (const table of ["events", "receipts", "revisions"])
      assert.equal(next.prepare("SELECT count(*) AS n FROM " + table).get()!.n, 2);
  } finally {
    next.close();
  }
});

test("the authenticated API creates a fresh ID, refuses other owners and compares versions", async (t) => {
  const provider = await issuer();
  const app = service(temporary(t), provider);
  try {
    const a = await login(app);
    provider.config.subject = "Bob";
    const b = await login(app);
    const { epoch } = a.account;
    const first = write(epoch, "local", null, white("Geometry"));
    const url = "/api/v1/pages/local";
    const put = {
      method: "PUT" as const,
      url,
      headers: preconditions(first.command),
      payload: first.patch!,
    };
    await isolated(app, a, b, put);
    const response = await request(app, a, put);
    assert.equal(response.statusCode, 200, response.body);
    const { version } = response.json();
    assert.deepEqual((await request(app, a, put)).json(), response.json());
    assert.equal(
      (await request(app, a, { ...put, headers: { ...put.headers, "x-mutation": "new" } }))
        .statusCode,
      412,
    );
    const change = write(epoch, "local", version, { formatVersion: 1, title: "Other", layers: [] });
    const patch = {
      url,
      method: "PATCH" as const,
      headers: preconditions(change.command),
      payload: change.patch!,
    };
    await foreign(app, a, b, {
      ...patch,
      headers: { ...patch.headers, "x-epoch": b.account.epoch },
    });
    assert.equal((await request(app, a, patch)).statusCode, 200);
    assert.equal(
      (await request(app, a, { ...patch, headers: { ...patch.headers, "x-mutation": "late" } }))
        .statusCode,
      412,
    );
    assert.equal((await request(app, a, { url })).json().head.title, "Other");
  } finally {
    await app.close();
    await provider.close();
  }
});
