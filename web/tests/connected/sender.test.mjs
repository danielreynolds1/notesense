import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import assert from "node:assert/strict";
import {
  accept,
  button,
  current,
  launch,
  openPanel,
  preview,
  readRows,
  rename,
  session,
  signed,
  synced,
} from "./fixture.mjs";

function inspect(data, owner, read) {
  const db = new DatabaseSync(join(data, owner + ".sqlite"), { readOnly: true });
  try {
    return read(db);
  } finally {
    db.close();
  }
}

test("close the submitting tab during a request, the surviving tab delivers its exact mutation once", async (t) => {
  const { device, data } = await launch(t);
  const { page, open, name } = await signed(device);
  const { owner } = await session(page);
  await rename(page, "Base");
  await synced(page);
  const started = Promise.withResolvers();
  const release = Promise.withResolvers();
  const mutations = [];
  await page.route("**/api/v1/pages/*", async (route) => {
    const req = route.request();
    if (req.method() !== "PATCH") return route.continue();
    mutations.push(req.headers()["x-mutation"]);
    if (mutations.length !== 1) return route.continue();
    const response = await route.fetch();
    assert.equal(response.status(), 200);
    started.resolve();
    await release.promise;
    await route.abort().catch(() => {});
  });
  await rename(page, "One publication");
  await started.promise;
  const peer = await open();
  await button(peer, "Pages, One publication").waitFor();
  assert.equal((await readRows(peer, name, "pending")).length, 1);
  const takeover = peer.waitForResponse((res) => res.request().method() === "PATCH");
  await page.close();
  release.resolve();
  const result = await takeover;
  assert.equal(result.status(), 200);
  assert.equal(result.request().headers()["x-mutation"], mutations[0]);
  await peer.waitForFunction(async (name) => {
    const db = await new Promise((resolve) => {
      const r = indexedDB.open(name);
      r.onsuccess = () => resolve(r.result);
    });
    const count = await new Promise((resolve) => {
      const r = db.transaction("pending").objectStore("pending").count();
      r.onsuccess = () => resolve(r.result);
    });
    db.close();
    return count === 0;
  }, name);
  assert.equal(mutations.length, 1);
  inspect(data, owner, (db) => {
    assert.equal(db.prepare("SELECT count(*) n FROM receipts").get().n, 2);
    assert.equal(db.prepare("SELECT revision FROM pages").get().revision, 2);
  });
});

test("an expired session during upload leaves the edition available until the owner signs in again", async (t) => {
  const { device, advance, data } = await launch(t);
  const { page, context, name } = await signed(device);
  const { owner } = await session(page);
  let sent = 0;
  await context.route("**/api/v1/uploads/**", async (route) => {
    if (route.request().method() !== "PUT") return route.continue();
    const response = await route.fetch();
    if (++sent === 1) advance(8 * 24 * 60 * 60 * 1000);
    await route.fulfill({ response });
  });
  await preview(page);
  await accept(page);
  await button(page, /Saved locally, Sign in to sync/).waitFor();
  assert.equal((await readRows(page, name, "pending")).length, 1);
  assert.equal((await readRows(page, name, "backgrounds")).length, 1);
  await openPanel(page);
  const redirect = page.waitForResponse((r) => r.url().includes("/api/v1/callback"));
  await button(page, "Sign in again").click();
  await redirect;
  await button(page, "Pages, Growth").waitFor();
  await synced(page);
  assert.equal((await readRows(page, name, "pending")).length, 0);
  inspect(data, owner, (db) => {
    assert.equal(db.prepare("SELECT count(*) n FROM editions").get().n, 1);
    assert.equal(
      db.prepare("SELECT count(*) n FROM resources WHERE published IS NOT NULL").get().n,
      3,
    );
  });
  assert.equal(sent, 4);
});

test("lost save 8, offline 9 and 10, restart and another device's save protect the successor", async (t) => {
  const { device, data } = await launch(t);
  const { page, context, open, name } = await signed(device);
  const { owner } = await session(page);
  for (let n = 1; n <= 7; n++) {
    await rename(page, "Save " + n);
    await synced(page);
  }
  let first;
  const accepted = Promise.withResolvers();
  await context.route("**/api/v1/pages/*", async (route) => {
    const req = route.request();
    if (req.method() !== "PATCH" || first) return route.continue();
    first = { mutation: req.headers()["x-mutation"], body: req.postData() };
    const result = await route.fetch();
    assert.equal(result.status(), 200);
    await context.setOffline(true);
    await route.abort();
    accepted.resolve();
  });
  await rename(page, "Save 8");
  await accepted.promise;
  await rename(page, "Save 9");
  await rename(page, "Save 10");
  assert.deepEqual(
    (await readRows(page, name, "pending"))[0].operations.map((op) => op.revision),
    [8, 10],
  );
  await page.close();
  const other = await signed(device);
  await openPanel(other.page);
  await current(other.page, "Save 8");
  await rename(other.page, "Other writer");
  await synced(other.page);
  const back = await open();
  await button(back, "Pages, Save 10").waitFor();
  const attempts = [];
  back.on("request", (req) => {
    if (req.method() === "PATCH")
      attempts.push({ mutation: req.headers()["x-mutation"], body: req.postData() });
  });
  await context.setOffline(false);
  await button(back, /Review conflict/).waitFor();
  assert.deepEqual(attempts[0], first);
  assert.equal(attempts.length, 2);
  assert.equal(JSON.parse(attempts[1].body).title, "Save 10");
  assert.deepEqual(
    (await readRows(back, name, "pending"))[0].operations.map((op) => op.revision),
    [10],
  );
  inspect(data, owner, (db) => {
    assert.equal(db.prepare("SELECT title FROM pages").get().title, "Other writer");
    assert.equal(db.prepare("SELECT count(*) n FROM receipts").get().n, 9);
  });
});
