import test from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { createServer } from "node:http";
import { once } from "node:events";
import pg from "pg";
import { service } from "./service.mjs";
import { pipeline } from "./pipeline.mjs";
import { create, items, stroke, note, reviewer } from "./review.mjs";
import { dynamics, testGroup } from "./directory.mjs";
import { bearingWithSetup } from "../web/tests/fixtures/bearing.mjs";

async function review(t) {
  const app = await service(t, { NOTESENSE_READERS: "1", NOTESENSE_WRITERS: "1" });
  const other = await app.launch();
  const api = pipeline(app);
  const v1 = await api.submit({ source: bearingWithSetup() });
  await api.grant([dynamics, testGroup]);
  const db = new pg.Client({ connectionString: app.database });
  await db.connect();
  app.after(() => db.end());
  const s = await reviewer(app),
    m = await reviewer(app, "Mei", "bearing", other.url);
  return { app, db, api, url: other.url, s, m, v1 };
}

test("strict ownership, placement, revision, text and item checks roll an entire batch back", async (t) => {
  const { app, db, api, s, m, v1, url } = await review(t);
  const own = s.layer,
    foreign = m.layer;
  const [base, theirs] = await Promise.all([s.save(create(own)), m.save(create(foreign))]);
  const before = await s.view();
  const valid = items(own, base, [[0, note(own, "rollback")]]);
  const index = async () => (await db.query("SELECT position FROM repository")).rows[0].position;
  const position = await index();
  for (const extra of [
    { owner: "Mei" },
    { author: "Sam" },
    { delete: true },
    { page: "other" },
    { report: {} },
    { format: 3 },
  ]) {
    await s.commit({ ...s.request([valid]), ...extra }, 400, url);
  }
  for (const other of [
    { kind: "remove", id: foreign, base: theirs },
    { kind: "rename", id: foreign, base: theirs, name: "Changed" },
    items(foreign, theirs, [[0, stroke(foreign)]]),
  ]) {
    assert.deepEqual(await s.commit(s.request([valid, other]), 404, url), { code: "missing" });
  }
  const n = note(own, "text"),
    brush = stroke(own).brush;
  for (const invalid of [
    stroke(foreign),
    { ...stroke(own), brush: { ...brush, colour: "url(evil)" } },
    { ...stroke(own), points: [] },
    { ...stroke(own), binding: { reference: v1.revision, key: "Vibration-trace" } },
    { ...n, version: 2 },
    { ...n, bounds: { ...n.bounds, left: 90 } },
    { ...n, doc: { type: "doc", content: [] } },
    {
      ...n,
      doc: {
        type: "doc",
        content: [{ type: "ordered_list", attrs: { order: 1 }, content: [{ type: "paragraph" }] }],
      },
    },
    {
      ...n,
      doc: {
        type: "doc",
        content: [
          {
            type: "paragraph",
            attrs: { align: "left" },
            content: [{ type: "text", text: "word", marks: [{ type: "link" }] }],
          },
        ],
      },
    },
    note(own, "  "),
    { ...n, visible: false },
  ]) {
    await s.commit(s.request([items(own, base, [[0, invalid]])]), 400);
  }
  for (const edit of [
    items(own, base, [[1, stroke(own)]]),
    items(own, base, [
      [0, n],
      [0, stroke(own)],
    ]),
    items(own, base, [[0, n]], [n.id]),
    create(own + "a", "REVIEW", "private"),
    create(own + "b", "BACKGROUND"),
    create(foreign + "x"),
    { ...valid, author: "claimed" },
  ]) {
    await s.commit(s.request([edit]), 400);
  }
  await s.commit(s.request([items(own, base, [], ["missing"])]), 404);
  await s.commit(
    s.request([
      items(own, base, [[0, stroke(own, "mark", { reference: "unrelated", key: "bearing-rms" })]]),
    ]),
    404,
  );
  assert.deepEqual(await s.view(), before);
  assert.equal(await index(), position);
  assert.deepEqual((await s.find("rollback")).rows, []);
  const attachment = { reference: v1.revision, key: "vibration-trace" };
  await s.save(items(own, base, [[0, stroke(own, "mark", attachment)]]));
  await s.commit(s.request([valid]), 409);
  assert.equal((await api.audit()).rows.length, 2);
  const another = pipeline(app, "VIB-17", "next");
  const { revision } = await another.submit({ grants: (await api.context()).grantVersion });
  const jo = await reviewer(app, "Jo");
  for (const path of [
    "/pages/next/revisions/" + v1.revision,
    "/pages/bearing/revisions/" + revision + "/resources/layout",
    "/pages/next/layers/" + own,
    "/pages/missing",
    "/pages/bearing/revisions/" + v1.revision + "/resources/source",
  ]) {
    for (const reader of [s, jo])
      assert.deepEqual(await reader.call(path, undefined, 404), { code: "missing" });
  }
});
test("append and refresh transfer one new stroke and leave 1500 earlier rows untouched", async (t) => {
  const { s, m, db, url } = await review(t);
  const layer = s.layer;
  const first = await s.save(create(layer));
  const base = await s.save(
    items(
      layer,
      first,
      Array.from({ length: 1500 }, (_, i) => [i, stroke(layer, String(i))]),
    ),
  );
  const before = await m.view(),
    { since } = await m.call("/changes");
  const rowVersions = async () =>
    (
      await db.query(
        "SELECT md5(string_agg(ctid::text||version,',' ORDER BY position)) AS stamp FROM items WHERE position<1500",
      )
    ).rows[0].stamp;
  const stamp = await rowVersions();
  const extra = stroke(layer);
  const body = s.request([items(layer, base, [[1500, extra]])]);
  const response = await s.commit(body);
  const feed = await m.read("/changes?since=" + encodeURIComponent(since), undefined, 200, {}, url);
  const changes = feed.json();
  assert.equal(changes.rows.length, 1);
  const refresh = await m.read(
    m.path + "/refresh",
    { version: before.version, layers: [[layer, base]] },
    200,
    {},
    url,
  );
  const [view] = refresh.json().layers;
  assert.equal(view.retain, 1500);
  assert.equal(view.items.length, 1);
  assert.equal(view.version, response.versions[0][1]);
  const batch = await m.read(m.path + "/items", {
    items: [[layer, extra.id]],
    version: changes.rows[0].version,
  });
  assert.deepEqual(batch.json(), [[layer, extra]]);
  assert.equal(await rowVersions(), stamp);
  const bytes =
    Buffer.byteLength(JSON.stringify(response)) +
    feed.rawPayload.length +
    batch.rawPayload.length +
    refresh.rawPayload.length;
  assert.ok(bytes < 3000, "incremental response bytes " + bytes);
  await s.save(create(layer + "p", "Hidden", "private"));
  const quiet = await m.call(
    "/changes?since=" + encodeURIComponent(changes.since),
    undefined,
    200,
    url,
  );
  assert.deepEqual(quiet, { more: false, rows: [], since: changes.since });
  assert.deepEqual(await m.call(m.path + "?known=" + changes.rows[0].version), { unchanged: true });
});

test("removal, restore, position changes and Undo do not reassign items or disclose personal activity", async (t) => {
  const { s, m, db, url } = await review(t);
  const l = s.layer;
  const base = await s.save(create(l, "Private", "private"));
  const notes = ["one", "two", "three"].map((word) => note(l, word, word));
  const v = await s.save(
    items(
      l,
      base,
      notes.map((n, i) => [i, n]),
    ),
  );
  const order = async () => (await s.view()).layers[0].items.map((pair) => pair[0]);
  const moved = await s.save(items(l, v, [[0, notes[2]]]));
  assert.deepEqual(await order(), [notes[2].id, notes[0].id, notes[1].id]);
  const removed = await s.save({ kind: "remove", id: l, base: moved });
  assert.deepEqual((await s.view()).layers, []);
  assert.deepEqual((await s.find("three")).rows, []);
  const restored = await s.save({ kind: "restore", id: l, base: removed });
  assert.equal((await s.find("three")).rows.length, 1);
  assert.equal((await m.find("three")).rows.length, 0);
  const publicHead = await m.view();
  assert.deepEqual(publicHead.layers, []);
  assert.deepEqual(
    await m.call(
      m.path + "/items",
      { version: publicHead.version, items: [[l, notes[1].id]] },
      404,
    ),
    { code: "missing" },
  );
  await m.call(m.path + "/layers/" + l, undefined, 404, url);
  await s.save(items(l, restored, [], [notes[2].id]));
  assert.deepEqual(await order(), [notes[0].id, notes[1].id]);
  assert.deepEqual((await s.find("three")).rows, []);
  assert.equal((await db.query("SELECT 1 FROM audit")).rowCount, 2);
});

async function until(check) {
  const end = Date.now() + 5000;
  while (!(await check())) {
    if (Date.now() > end) throw Error("database operation did not enter expected state");
    await wait(15);
  }
}
test("drop replies on both sides of commit, retry after colleague, then revoke while queued", async (t) => {
  const { app, s, m, api, db, url } = await review(t);
  const l = s.layer,
    base = await s.save(create(l));
  let dropAfter = false,
    receipt;
  const relay = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    if (dropAfter) {
      const r = await fetch(app.url + req.url, {
        method: "POST",
        headers: { ...s.headers, "content-type": "application/json" },
        body: Buffer.concat(chunks),
      });
      receipt = await r.json();
    }
    res.destroy();
  }).listen(0, "127.0.0.1");
  await once(relay, "listening");
  app.after(() => relay.close());
  const uncertain = "http://127.0.0.1:" + relay.address().port;
  const first = s.request([items(l, base, [[0, stroke(l)]])]);
  await assert.rejects(s.commit(first, 200, uncertain), /fetch failed/);
  assert.equal((await db.query("SELECT 1 FROM items")).rowCount, 0);
  const accepted = await s.commit(first, 200, url);
  const next = s.request([items(l, accepted.versions[0][1], [[1, note(l, "Recorded")]])]);
  dropAfter = true;
  await assert.rejects(s.commit(next, 200, uncertain), /fetch failed/);
  assert.equal(receipt.mutation, next.mutation);
  await m.save(create(m.layer));
  assert.deepEqual(await s.commit(next, 200, url), receipt);
  assert.equal((await db.query("SELECT 1 FROM items")).rowCount, 2);
  assert.equal(
    (await db.query("SELECT 1 FROM receipts WHERE mutation=$1", [next.mutation])).rowCount,
    1,
  );

  // Block a first writer in PostgreSQL and queue a second on the application limiter.
  await db.query("BEGIN; SELECT * FROM repository FOR UPDATE");
  try {
    const firstOp = s.commit(next, 401);
    await until(
      async () =>
        (
          await db.query(
            "SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND application_name='notesense'",
          )
        ).rowCount > 0,
    );
    const checks = app.dir.config.lookups;
    const queued = s.commit(
      s.request([{ kind: "remove", id: l, base: receipt.versions[0][1] }]),
      401,
    );
    await until(() => app.dir.config.lookups > checks);
    // Sign out at another instance from the same session while both are blocked.
    await s.read("/sign-out", {}, 204, {}, url);
    await db.query("COMMIT");
    await Promise.all([firstOp, queued]);
  } finally {
    if (db.getTransactionStatus() !== "I") await db.query("ROLLBACK");
  }
  const again = await reviewer(app);
  assert.deepEqual(await again.commit(next), receipt);
  await api.grant([testGroup]);
  assert.deepEqual(await again.commit(next, 404, url), { code: "missing" });
  assert.equal(
    (await db.query("SELECT removed FROM layers WHERE id=$1", [l])).rows[0].removed,
    false,
  );
});

test("a grant withdrawn during a read snapshot blocks release and cancellation interrupts PostgreSQL", async (t) => {
  const { app, s, db, api, url } = await review(t);
  // Open the second writer pool before taking a schema lock. New physical
  // connections validate the GIN index and would also queue on that lock.
  const { grantVersion: version } = await api.grant([dynamics, testGroup], { url });
  await s.find("bearing");
  const lock = async () => db.query("BEGIN; LOCK TABLE fragments IN ACCESS EXCLUSIVE MODE");
  const waiting = async () =>
    (await db.query("SELECT 1 FROM pg_locks WHERE relation='fragments'::regclass AND NOT granted"))
      .rowCount > 0;
  try {
    await lock();
    const controller = new AbortController();
    const request = fetch(app.url + "/api/v2/search", {
      method: "POST",
      headers: { ...s.headers, "content-type": "application/json" },
      body: '{"query":"p"}',
      signal: controller.signal,
    });
    await until(waiting);
    controller.abort();
    await assert.rejects(request, { name: "AbortError" });
    await until(async () => !(await waiting()));
    const held = s.find("bearing", undefined, 404);
    await until(waiting);
    const count = app.dir.config.lookups;
    const queued = s.find("bearing");
    await until(() => app.dir.config.lookups > count);
    await api.grant([testGroup], { url, version });
    await db.query("COMMIT");
    assert.deepEqual(await held, { code: "missing" });
    assert.deepEqual(await queued, { rows: [], after: null });
  } finally {
    if (db.getTransactionStatus() !== "I") await db.query("ROLLBACK");
  }
  app.dir.config.fault = "invalid";
  assert.deepEqual(await s.find("absent", undefined, 503), { code: "unavailable" });
});
test("20 plus 3 hits across pods, bound to the same query, login and reader-visible state", async (t) => {
  const { s, m, db, api, app, url } = await review(t);
  // Fixed edit times and conflicting lower-priority text on every candidate.
  await db.query(`
  BEGIN;
  INSERT INTO pages SELECT 'p'||lpad(n::text,2,'0'),'VIB-17','Dolphin '||n,'first',n,'v'||n FROM generate_series(1,23) n;
  INSERT INTO reports SELECT id,'first',1,'{}','["another Dolphin"]','[]','x','html','d','c',title,'[]' FROM pages WHERE latest='first';
  INSERT INTO fragments SELECT id,NULL,'title','',0,title,lower(title) FROM pages WHERE latest='first';
  INSERT INTO fragments SELECT id,NULL,'report','first',0,'another Dolphin','another dolphin' FROM pages WHERE latest='first';
  COMMIT;
 `);
  const first = await s.find("Dolphin");
  assert.equal(first.rows.length, 20);
  assert.ok(first.rows.every((r) => r.field === "title" && r.excerpt === r.title && !r.revision));
  assert.ok(first.after);
  const { since } = await s.call("/changes");
  await m.save(create(m.layer, "Personal", "private"));
  const result = await s.find(" DOLPHIN ", first.after, 200, url);
  assert.deepEqual(
    result.rows.map((r) => r.id),
    ["p03", "p02", "p01"],
  );
  assert.equal(result.after, null);
  const quiet = await s.call("/changes?since=" + encodeURIComponent(since), undefined, 200, url);
  assert.deepEqual(quiet, { rows: [], since, more: false });
  await s.find("olph", first.after, 409, url);
  const login = await reviewer(app);
  await login.find("Dolphin", first.after, 409, url);
  await login.call("/changes?since=" + encodeURIComponent(since), undefined, 409);
  await m.save(create(m.layer + "s", "Shared"));
  await s.find("Dolphin", first.after, 409, url);
  const fresh = await s.find("Dolphin");
  await api.grant([testGroup]);
  await s.find("Dolphin", fresh.after, 409, url);
  await s.call("/changes?since=" + encodeURIComponent(since), undefined, 409, url);
});
