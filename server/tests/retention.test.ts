import { test } from "node:test";
import assert from "node:assert/strict";
import { createPage } from "../../web/src/model/page";
import { label } from "../../web/tests/fixtures/mixed";
import { pack } from "../../web/src/sync/content";
import { preconditions, recoveryMs } from "../../web/src/sync/protocol";
import { stage } from "../src/uploads";
import { publish } from "../src/publication";
import { readManifest, readPage } from "../src/pages";
import { checkIndex } from "../src/projection";
import { temporary } from "./helpers";
import { library } from "./pages";
import { create, lesson, write, white } from "./writes";
import { service, issuer, login } from "./connected";
import { request, foreign } from "./isolation";

test("retain two saves and all approved editions through recovery and item retirement", async (t) => {
  const { db, epoch } = library(temporary(t));
  try {
    const initial = await publish(db, await create(db, epoch), 1);
    const { edition, objects } = await pack(initial.id, lesson("Whale", "two"), () =>
      crypto.randomUUID(),
    );
    for (const { upload, bytes } of objects) stage(db, upload, 0, bytes, 2);
    const appended = await publish(
      db,
      write(epoch, initial.id, initial.version, {
        formatVersion: 2,
        layers: [{ id: "notes", put: [label], order: [label.id] }],
        append: [edition],
      }),
      2,
    );
    const third = await publish(
      db,
      write(epoch, initial.id, appended.version, {
        formatVersion: 2,
        title: "Third",
        layers: [{ id: "notes", put: [{ ...label, bounds: { ...label.bounds, left: 31 } }] }],
      }),
      3,
    );
    const recovered = await publish(
      db,
      write(epoch, initial.id, third.version, {
        formatVersion: 2,
        title: "Marine",
        layers: [{ id: "notes", put: [label] }],
      }),
      4,
    );
    assert.notEqual(recovered.version, appended.version);
    const read = readPage(db, initial.id);
    assert.deepEqual(
      read.manifest.page.background.map((e) => e.id),
      ["one", "two"],
    );
    assert.equal(read.items[0]![1].id, label.id);
    assert.equal(readManifest(db, initial.id, 3).title, "Third");
    assert.throws(() => readManifest(db, initial.id, 2));
    for (const table of ["items", "revisions", "editions"])
      assert.equal(db.prepare("SELECT count(*) AS n FROM " + table).get()!.n, 2);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM lookup WHERE lookup MATCH 'wha'").get()!.n,
      1,
    );
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM lookup WHERE lookup MATCH 'dol'").get()!.n,
      0,
    );
    checkIndex(db);
  } finally {
    db.close();
  }
});

test("the server clock controls the exact restore boundary and invalidates stale generations", async (t) => {
  const { db, epoch } = library(temporary(t));
  try {
    const original = await publish(db, await create(db, epoch), 1);
    const accepted = 2 * 86400000;
    const trash = write(epoch, original.id, original.version, null, "trash");
    const removed = await publish(db, trash, accepted);
    assert.equal(removed.expiresAt, accepted + recoveryMs);
    assert.equal(db.prepare("SELECT count(*) AS n FROM fragments").get()!.n, 0);
    assert.throws(() => readPage(db, original.id), { code: "missing" });
    const restored = await publish(
      db,
      write(epoch, original.id, removed.version, null, "restore"),
      removed.expiresAt! - 1,
    );
    assert.equal(restored.generation, 3);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM lookup WHERE lookup MATCH 'dol'").get()!.n,
      1,
    );
    assert.deepEqual(await publish(db, trash, removed.expiresAt!), removed);
    await assert.rejects(
      publish(
        db,
        write(epoch, original.id, original.version, { formatVersion: 2, layers: [] }),
        removed.expiresAt!,
      ),
      { code: "stale" },
    );
    const again = await publish(
      db,
      write(epoch, original.id, restored.version, null, "trash"),
      removed.expiresAt! + 1,
    );
    assert.equal(again.expiresAt, removed.expiresAt! + 1 + recoveryMs);
    await assert.rejects(
      publish(db, write(epoch, original.id, again.version, null, "restore"), again.expiresAt!),
      { code: "retired" },
    );
    const copy = await publish(
      db,
      await create(
        db,
        epoch,
        { page: createPage("copy", "notes", lesson("Dolphin")), title: "Copy" },
        again.expiresAt!,
      ),
      again.expiresAt!,
    );
    assert.equal(readPage(db, copy.id).head.title, "Copy");
    checkIndex(db);
  } finally {
    db.close();
  }
});

test("foreign removal and restoration reveal no page state", async (t) => {
  const idp = await issuer();
  const app = service(temporary(t), idp);
  try {
    const a = await login(app);
    idp.config.subject = "Bob";
    const b = await login(app);
    const { epoch } = a.account;
    const page = write(epoch, "local", null, white("Untitled"));
    const url = "/api/v1/pages/local";
    const created = await request(app, a, {
      url,
      method: "PUT",
      headers: preconditions(page.command),
      payload: page.patch!,
    });
    let version = created.json().version;
    for (const action of ["trash", "restore"] as const) {
      const headers = preconditions(write(epoch, "local", version, null, action).command);
      const opts = {
        url: action === "trash" ? url : url + "/restore",
        method: action === "trash" ? ("DELETE" as const) : ("POST" as const),
        headers,
      };
      await foreign(app, a, b, { ...opts, headers: { ...headers, "x-epoch": b.account.epoch } });
      const result = await request(app, a, opts);
      assert.equal(result.statusCode, 200, result.body);
      version = result.json().version;
    }
  } finally {
    await app.close();
    await idp.close();
  }
});
