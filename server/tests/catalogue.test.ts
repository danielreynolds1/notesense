import assert from "node:assert/strict";
import test from "node:test";
import { list, changes } from "../src/catalogue";
import { openLibrary } from "../src/database";
import { maintain } from "../src/maintenance";
import { publish } from "../src/publication";
import { temporary } from "./helpers";
import { library } from "./pages";
import { white, write } from "./writes";
import { login, issuer, service } from "./connected";
import { request, isolated } from "./isolation";

test("resume a listing across a restart and replay interleaved changes without omissions", async (t) => {
  const root = temporary(t);
  const { db, owner, epoch } = library(root);
  const versions = new Map<string, string>();
  for (const id of ["d", "b", "c", "a", "e", "f"]) {
    const saved = await publish(db, write(epoch, id, null, white("Same")), 1);
    versions.set(id, saved.version);
  }
  const first = list(db, "active", undefined, 2);
  assert.deepEqual(
    first.rows.map((r) => r.id),
    ["a", "b"],
  );
  db.close();
  const next = openLibrary(root, owner);
  try {
    await publish(
      next,
      write(epoch, "a", versions.get("a")!, { formatVersion: 1, layers: [], title: "Updated" }),
      2,
    );
    await publish(next, write(epoch, "g", null, white("New")), 3);
    const removed = await publish(next, write(epoch, "b", versions.get("b")!, null, "trash"), 4);
    const restored = await publish(next, write(epoch, "c", versions.get("c")!, null, "trash"), 5);
    await publish(next, write(epoch, "c", restored.version, null, "restore"), 6);
    const known = new Map(first.rows.map((r) => [r.id, r]));
    let key = first.after;
    while (key) {
      const page = list(next, "active", key, 2);
      assert.equal(page.changes, first.changes);
      for (const row of page.rows) known.set(row.id, row);
      key = page.after;
    }
    let after = first.changes;
    let batches = 0;
    for (;;) {
      const feed = changes(next, after, 2);
      batches++;
      for (const r of feed.rows) {
        if ("retired" in r || r.expiresAt !== null) known.delete(r.id);
        else known.set(r.id, r);
      }
      after = feed.after;
      if (!feed.more) break;
    }
    assert.equal(batches, 2);
    assert.deepEqual(known, new Map(list(next, "active").rows.map((r) => [r.id, r])));
    assert.deepEqual(
      list(next, "trash").rows.map((r) => r.id),
      ["b"],
    );
    maintain(next, removed.expiresAt!);
    assert.deepEqual(changes(next, after).rows, [
      { id: "b", retired: true, sequence: 12, generation: 2 },
    ]);
    assert.throws(() => list(next, "trash", first.after!), { code: "cursor" });
    assert.throws(() => changes(next, first.changes + "x"), { code: "cursor" });
    next.exec("UPDATE library SET epoch='restored'");
    assert.throws(() => changes(next, first.changes), { code: "cursor" });
  } finally {
    next.close();
  }
});

test("bound catalogue and change cursors to the authenticated library", async (t) => {
  const idp = await issuer();
  const app = service(temporary(t), idp);
  try {
    const a = await login(app);
    idp.config.subject = "Bob";
    const b = await login(app);
    const route = { url: "/api/v1/pages?state=active" };
    await isolated(app, a, b, route);
    const first = await request(app, a, route);
    assert.equal(first.statusCode, 200, first.body);
    const feed = { url: "/api/v1/changes?after=" + first.json().changes };
    await isolated(app, a, b, feed);
    assert.deepEqual((await request(app, a, feed)).json().rows, []);
    assert.deepEqual((await request(app, b, feed)).json(), { code: "cursor" });
  } finally {
    await app.close();
    await idp.close();
  }
});
