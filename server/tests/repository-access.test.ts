import { test } from "node:test";
import assert from "node:assert/strict";
import type { Head, LayerView } from "../../web/src/repository/protocol";
import { api } from "../../web/src/repository/protocol";
import { staff, dynamics, testGroup } from "./directory";
import { serviceFixture, expected, reader, addReport } from "./repository-fixture";
import { atomic, meta } from "../src/repo/store";
import { changed, commit } from "../src/repo/journal";
import { permitted } from "../src/repo/access";
import { RepositoryPool } from "../src/repo/pool";

test("the independent worked matrix matches actual authorised page, revision, layer and item reads", async (t) => {
  const { client, signIn } = await serviceFixture(t);
  for (const [person, want] of Object.entries(expected)) {
    const request = client(await signIn(person));
    const listed = (await request("/pages")).json();
    assert.deepEqual(
      listed.rows.map((r: Head) => r.id),
      want.pages,
    );
    const status = person === "Jo" ? 404 : 200;
    const page = (await request("/pages/vib", undefined, status)).json();
    await request("/pages/vib/revisions/vib-one", undefined, status);
    await request("/pages/vib/revisions/vib-one/resources/vib-layout", undefined, status);
    if (person === "Jo") {
      assert.deepEqual(page, { code: "missing" });
      continue;
    }
    assert.deepEqual(
      page.layers.map((l: LayerView) => l.id),
      want.layers,
    );
    assert.equal(page.layers[0].author.id, staff.Sam);
    const pairs = want.layers.map((l) => [l, "one"]);
    const items = await request("/pages/vib/items", { version: page.version, items: pairs });
    assert.equal(items.json().length, pairs.length);
    if (person !== "Sam") {
      assert(!JSON.stringify(page).includes("hypothesis"));
      const other = await request("/pages/vib/layers/sam-hypothesis", undefined, 404);
      const absent = await request("/pages/vib/layers/missing", undefined, 404);
      assert.equal(other.body, absent.body);
      const mixed = await request(
        "/pages/vib/items",
        { version: page.version, items: [...pairs, ["sam-hypothesis", "one"]] },
        404,
      );
      assert.equal(mixed.body, absent.body);
    }
  }
});
test("nested assets and report identities cannot be borrowed from another analysis", async (t) => {
  const { signIn, client } = await serviceFixture(t);
  const get = client(await signIn("Sam"));
  for (const path of [
    "thermal",
    "thermal/revisions/thermal-one",
    "thermal/revisions/thermal-one/resources/thermal-layout",
    "vib/revisions/thermal-one",
    "vib/revisions/thermal-one/resources/thermal-layout",
    "vib/revisions/vib-one/resources/thermal-layout",
    "vib/revisions/vib-one/resources/source",
  ]) {
    assert.deepEqual((await get("/pages/" + path, undefined, 404)).json(), { code: "missing" });
  }
});
test("the next directory lookup controls an open session and forbids partial or client groups", async (t) => {
  const { signIn, client, app, dir } = await serviceFixture(t);
  const u = await signIn("Sam"),
    get = client(u);
  await get("/pages/vib");
  dir.groups.Sam = [];
  const r = await app.inject({
    url: api + "/pages/vib",
    cookies: u.cookies,
    headers: { ...u.headers, "x-groups": dynamics },
  });
  assert.equal(r.statusCode, 404);
  dir.groups.Sam = [testGroup];
  dir.config.fault = "offline";
  assert.deepEqual((await get("/pages", undefined, 503)).json(), { code: "unavailable" });
});
test("a grant withdrawn while work waits is rechecked at the final transaction", async (t) => {
  const { signIn, client, db, history, database } = await serviceFixture(t);
  const both = reader("Both"),
    get = client(await signIn("Both"));
  await get("/pages/vib");
  const revoke = (group: string) =>
    db.query("DELETE FROM grants WHERE analysis='VIB-17' AND group_id=$1", [group]);
  await revoke(dynamics);
  await get("/pages/vib");
  await revoke(testGroup);
  await get("/pages/vib", undefined, 404);
  await get("/pages/thermal");
  const queued = {
    actor: both.author.id,
    epoch: (await meta(db)).epoch,
    mutation: "late",
    request: {},
  };
  await assert.rejects(
    () =>
      commit(
        db,
        history,
        queued,
        () => permitted(db, both, "vib"),
        () => assert.fail(),
      ),
    { code: "missing" },
  );
  const pool = await RepositoryPool.start({ database, history, tenant: both.tenant }, 2);
  try {
    const pending = pool.read("pageView", both, "thermal");
    Atomics.store(both.revoked, 0, 1);
    await assert.rejects(pending, { code: "sign_in" });
  } finally {
    await pool.close();
  }
});
test("private activity cannot move another reader's clock or invalidate a continuation", async (t) => {
  const { signIn, client, db } = await serviceFixture(t);
  await atomic(db, async () => {
    for (let i = 0; i < 22; i++)
      await addReport(db, "extra" + String(i).padStart(2, "0"), "VIB-17", i + 3);
  });
  const mei = client(await signIn("Mei")),
    sam = client(await signIn("Sam"));
  const sample = async () => [(await mei("/pages/vib")).body, (await mei("/pages")).json().rows];
  const before = await sample();
  const cursor = (await mei("/pages")).json().after;
  const updates = (await mei("/changes")).json().since;
  const myUpdates = (await sam("/changes")).json().since;
  await atomic(db, async () => changed(db, "vib", staff.Sam!, 1000));
  assert.deepEqual(await sample(), before);
  assert.equal((await mei("/pages?after=" + cursor)).json().rows.length, 4);
  assert.deepEqual((await mei("/changes?since=" + updates)).json(), {
    since: updates,
    more: false,
    rows: [],
  });
  assert.equal((await sam("/changes?since=" + myUpdates)).json().rows[0].editedAt, 1000);
  await sam("/pages?after=" + cursor, undefined, 409);
  await db.query("DELETE FROM grants WHERE analysis='VIB-17'");
  await mei("/pages?after=" + cursor, undefined, 409);
  await mei("/changes?since=" + updates, undefined, 409);
});

test("the old private protocol cannot discover, upload, replay or mutate an identically named repository page", async (t) => {
  const { app, signIn, client, db } = await serviceFixture(t);
  const who = await signIn("Sam"),
    read = client(who);
  const before = await read("/pages/vib"),
    position = (await meta(db)).position;
  for (const [method, path] of [
    ["GET", "pages"],
    ["GET", "session"],
    ["GET", "pages/vib"],
    ["PATCH", "pages/vib"],
    ["POST", "uploads"],
    ["POST", "pages/vib/commits"],
    ["DELETE", "pages/vib"],
    ["POST", "search"],
  ] as const) {
    const r = await app.inject({
      method,
      url: "/api/v1/" + path,
      cookies: who.cookies,
      headers: { ...who.headers, "x-mutation": "old" },
      ...(method !== "GET" && { payload: { page: "vib" } }),
    });
    assert.equal(r.statusCode, 404);
    assert.deepEqual(r.json(), { code: "missing" });
  }
  assert.equal((await read("/pages/vib")).body, before.body);
  assert.equal((await meta(db)).position, position);
});
