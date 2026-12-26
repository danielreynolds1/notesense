import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, renameSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { createPage } from "../../web/src/model/page";
import { preconditions, recoveryMs } from "../../web/src/sync/protocol";
import { changes, list } from "../src/catalogue";
import { identity, libraryPath, openLibrary } from "../src/database";
import { expire } from "../src/maintenance";
import { current, readObject, readPage } from "../src/pages";
import { publish } from "../src/publication";
import { search } from "../src/search";
import { recover, snapshot } from "../src/snapshot";
import { issuer, login, service } from "./connected";
import { temporary } from "./helpers";
import { library } from "./pages";
import { create, lesson, white, write } from "./writes";

test("online backup reads the last full publication and both content slots for the right owner", async (t) => {
  const root = temporary(t);
  const target = join(root, "copy");
  const a = library(root);
  const b = library(root, "B");
  const start = await publish(a.db, await create(a.db, a.epoch), 1);
  const request = write(a.epoch, "page", start.version, {
    formatVersion: 2,
    title: "Whale",
    layers: [],
  });
  const next = await publish(a.db, request, 2);
  await publish(b.db, write(b.epoch, "page", null, white("Different owner")), 4);
  b.db.close();
  // Suspend a writer between its first update and publication.
  a.db.exec("BEGIN IMMEDIATE; UPDATE pages SET title='in progress'; DELETE FROM resources");
  try {
    assert.deepEqual(await snapshot(root, target), { accounts: 2, pages: 2, objects: 3 });
  } finally {
    a.db.exec("ROLLBACK");
    a.db.close();
  }
  const saved = openLibrary(target, a.owner, "read");
  const other = openLibrary(target, b.owner, "read");
  try {
    assert.equal(readPage(saved, "page").head.version, next.version);
    assert.equal(readPage(saved, "page").head.title, "Whale");
    assert.equal(readPage(other, "page").head.title, "Different owner");
    assert.equal(saved.prepare("SELECT * FROM receipts").all().length, 2);
    assert.equal(saved.prepare("SELECT * FROM revisions").all().length, 2);
    assert.equal(saved.prepare("SELECT * FROM resources").all().length, 3);
  } finally {
    saved.close();
    other.close();
  }
  await assert.rejects(snapshot(root, target));
});

test("a failed lifecycle export is retried before returning the original receipt", async (t) => {
  const root = temporary(t);
  const { db, epoch, owner } = library(root);
  const page = await publish(db, write(epoch, "p", null, white("first")), 1);
  const file = libraryPath(join(root, "history"), owner);
  const command = write(epoch, "p", page.version, null, "trash");
  renameSync(file, file + ".offline");
  await assert.rejects(publish(db, command, 5), { code: "unavailable" });
  assert.equal(db.prepare("SELECT count(*) AS n FROM outbox").get()!.n, 1);
  renameSync(file + ".offline", file);
  const result = await publish(db, command, 8);
  assert.equal(result.expiresAt, 5 + recoveryMs);
  // Simulate a crash after updating the log and before clearing the outbox.
  db.prepare("INSERT INTO outbox VALUES(1,?)").run(result.sequence);
  assert.deepEqual(await publish(db, command, 9), result);
  assert.equal(db.prepare("SELECT count(*) AS n FROM outbox").get()!.n, 0);
  db.close();
  const log = new DatabaseSync(file, { readOnly: true });
  assert.equal(log.prepare("SELECT count(*) AS n FROM history").get()!.n, 1);
  log.close();
});

test("restore respects later removal, intervening restoration, expiry, missing content and ownership", async (t) => {
  const root = temporary(t);
  const { db, epoch, owner } = library(root);
  const other = library(root, "B");
  await publish(other.db, write(other.epoch, "new", null, white("Dolphin")), 1);
  other.db.close();
  const ids = ["elapsed", "expired", "returned", "pending", "untouched"];
  for (const id of ids) {
    const named = { page: createPage(id, "notes", lesson("Dolphin")), title: id };
    await publish(db, await create(db, epoch, named), 1);
  }
  const image = readPage(db, "returned").manifest.page.background[0]!.assets[0]!.file;
  // Lost derived rows must be repaired from the authoritative pages.
  db.exec("DELETE FROM fragments WHERE page='untouched'");
  const saved = join(root, "saved"),
    dest = join(root, "verified");
  await snapshot(root, saved);
  const trash = (id: string, now: number) =>
    publish(db, write(epoch, id, current(db, id)!.version, null, "trash"), now);
  await trash("elapsed", 5);
  const removed = await trash("expired", 2);
  const undone = await trash("returned", 3);
  await publish(db, write(epoch, "returned", undone.version, null, "restore"), 4);
  await trash("pending", 11);
  await publish(db, write(epoch, "late", null, white("not in backup")), 12);
  await trash("late", 13);
  assert(expire(db, "expired", removed.generation, 2 + recoveryMs));
  db.close();
  assert.deepEqual(await recover(saved, join(root, "history"), dest, () => recoveryMs + 5), {
    accounts: 2,
    pages: 4,
    objects: 9,
  });
  const restored = openLibrary(dest, owner);
  try {
    assert.deepEqual(
      list(restored, "active").rows.map((row) => row.id),
      ["returned", "untouched"],
    );
    assert.deepEqual(
      list(restored, "trash").rows.map((row) => row.id),
      ["pending"],
    );
    assert.deepEqual(
      search(restored, { query: "olph" }).rows.map((hit) => hit.id),
      ["returned", "untouched"],
    );
    assert.deepEqual(
      restored
        .prepare("SELECT id FROM retired ORDER BY id")
        .all()
        .map((r) => r.id),
      ["elapsed", "expired", "late"],
    );
    assert.equal(current(restored, "returned")?.generation, 3);
    const version = current(restored, "returned")!.version;
    assert.equal(readObject(restored, "returned", version, image.id).length, image.bytes);
    assert.equal(
      restored
        .prepare("SELECT count(*) AS n FROM resources WHERE page IN ('elapsed','expired')")
        .get()!.n,
      0,
    );
    assert.throws(
      () => readObject(restored, "untouched", current(restored, "untouched")!.version, image.id),
      { code: "missing" },
    );
    const again = await publish(
      restored,
      write(identity(restored).epoch, "returned", version, null, "trash"),
      recoveryMs + 6,
    );
    assert.equal(again.generation, 4);
  } finally {
    restored.close();
  }
});

test("invalid assets, damaged snapshots and the wrong recovery log never become a served directory", async (t) => {
  const root = temporary(t);
  const { db, owner, epoch } = library(root);
  await publish(db, await create(db, epoch), 1);
  const target = join(root, "backup"),
    dest = join(root, "verified");
  await snapshot(root, target);
  db.exec("UPDATE resources SET contents=zeroblob(bytes) WHERE kind='image'");
  db.close();
  await assert.rejects(snapshot(root, dest));
  assert(!existsSync(dest));
  const file = libraryPath(join(root, "history"), owner);
  const log = new DatabaseSync(file);
  log.exec("UPDATE origin SET owner='different'");
  log.close();
  await assert.rejects(recover(target, join(root, "history"), dest));
  assert(!existsSync(dest));
  const bad = new DatabaseSync(libraryPath(target, owner));
  bad.exec("DELETE FROM resources");
  bad.close();
  await assert.rejects(recover(target, join(root, "history"), dest));
  assert(!existsSync(dest));
});

test("run the recovery commands, revoke sessions and cursors, refuse stale writes, then use a compatible reader", async (t) => {
  const root = temporary(t);
  const idp = await issuer();
  t.after(() => idp.close());
  const app = service(root, idp);
  t.after(() => app.close());
  const a = await login(app);
  const { owner, epoch } = a.account;
  const db = openLibrary(root, owner);
  t.after(() => {
    if (db.isOpen) db.close();
  });
  const request = await create(db, epoch);
  const initial = await publish(db, request, 1);
  const cursor = list(db, "active").changes;
  const pending = write(epoch, "page", initial.version, {
    formatVersion: 2,
    layers: [],
    title: "pending",
  });
  db.close();
  await app.close();
  const saved = join(root, "saved"),
    dest = join(root, "reader");
  const run = (...args: string[]) =>
    execFileSync(process.execPath, ["dist/src/admin.js", ...args], { encoding: "utf8" });
  assert.match(run("backup", root, saved), /objects: 3/);
  assert.throws(() => service(saved, idp), /Restore and verify/);
  assert.match(run("restore", saved, join(root, "history"), dest), /objects: 3/);
  const recovered = service(dest, idp);
  try {
    assert.equal(
      (await recovered.inject({ url: "/api/v1/pages", cookies: a.cookies, headers: a.headers }))
        .statusCode,
      401,
    );
    const fresh = await login(recovered);
    assert.equal(fresh.account.owner, owner);
    assert.notEqual(fresh.account.epoch, epoch);
    const check = openLibrary(dest, owner);
    t.after(() => {
      if (check.isOpen) check.close();
    });
    assert.throws(() => changes(check, cursor), { code: "cursor" });
    await assert.rejects(publish(check, request), { code: "epoch" });
    await assert.rejects(publish(check, pending), { code: "epoch" });
    const oldBase = { ...pending, command: { ...pending.command, epoch: fresh.account.epoch } };
    await assert.rejects(publish(check, oldBase), { code: "stale" });
    const page = readPage(check, "page");
    assert.notEqual(page.head.version, initial.version);
    check.close();
  } finally {
    await recovered.close();
  }
  const reader = service(dest, idp, Date.now, true);
  try {
    const fresh = await login(reader);
    const actor = { headers: fresh.headers, cookies: fresh.cookies };
    const page = await reader.inject({ ...actor, url: "/api/v1/pages/page" });
    assert.equal(page.statusCode, 200);
    const base = page.json().head.version;
    const mutation = write(fresh.account.epoch, "page", base, null, "trash");
    const rejected = await reader.inject({
      ...actor,
      method: "DELETE",
      url: "/api/v1/pages/page",
      headers: { ...fresh.headers, ...preconditions(mutation.command) },
    });
    assert.equal(rejected.statusCode, 503);
    const hits = await reader.inject({
      ...actor,
      method: "POST",
      url: "/api/v1/search",
      payload: { query: "Dolphin" },
    });
    assert.deepEqual(
      hits.json().rows.map((row: { id: string }) => row.id),
      ["page"],
    );
    const image = page.json().manifest.page.background[0].assets[0].file;
    const reply = await reader.inject({
      ...actor,
      url: "/api/v1/pages/page/objects/" + image.id + "?version=" + base,
    });
    assert.equal(reply.rawPayload.length, image.bytes);
  } finally {
    await reader.close();
  }
});
