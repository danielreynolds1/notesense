import assert from "node:assert/strict";
import test from "node:test";
import type { Hit, Listing } from "../../web/src/repository/protocol";
import { label } from "../../web/tests/fixtures/mixed";
import { encodeItem } from "../../web/src/storage/document";
import { checkIndex, noteText, rebuildText, reportText } from "../src/repo/projection";
import { search } from "../src/repo/search";
import { atomic, type Store } from "../src/repo/store";
import { changed } from "../src/repo/journal";
import { addReport, reader, serviceFixture } from "./repository-fixture";
import { create, items, note, published, sam, secret, stroke } from "./published";
import { repositoryServer } from "../src/repo/server";
import { login, tenant } from "./directory";
import { staff } from "./directory";
const rows = async (db: Store, query: string, who: "Sam" | "Mei" | "Both" | "Jo" = "Sam") =>
  (await search(db, reader(who), { query })).rows;
const projection = async (db: Store) =>
  (await db.query("SELECT * FROM fragments ORDER BY page,field,source,part")).rows;

test("only approved current text and live notes are indexed, atomically and reproducibly", async (t) => {
  const { s, m, report, first, db, grants } = await published(t);
  const initial = (await rows(db, "initial"))[0]!;
  assert.equal(initial.revision, first);
  for (const excluded of [
    "discarded",
    "Report.html",
    "bearing-rms",
    "mm/s",
    "chart",
    "Script",
    "unsaved",
  ])
    assert.deepEqual(await rows(db, excluded), []);
  const next = await report("Corrected", first);
  assert.deepEqual(await rows(db, "Initial"), []);
  assert.equal((await rows(db, "Corrected"))[0]!.revision, next);
  let base = await s.change(create(sam));
  const before = await projection(db);
  base = await s.change(items(sam, base, [stroke(sam, "Dolphin")]));
  assert.deepEqual(await projection(db), before);
  assert.deepEqual(await rows(db, "Dolphin"), []);
  const rich = { ...encodeItem(label), id: sam + "_formatted" };
  base = await s.change(items(sam, base, [rich]));
  for (const term of ["Signal", "Last line", "First"])
    assert.equal((await rows(db, term))[0]!.field, "note");
  assert.deepEqual(await rows(db, "FirstLast"), []);
  const p = await s.change(create(secret, "private", "My note"));
  await s.change(items(secret, p, [note(secret, "Corrected secret")]));
  assert.equal((await rows(db, "corrected"))[0]!.field, "note");
  assert.equal((await rows(db, "corrected", "Mei"))[0]!.field, "report");
  assert.deepEqual((await m.read("/search", { query: "secret" })).json(), {
    rows: [],
    after: null,
  });
  const snapshot = await projection(db);
  await s.save(
    [
      items(sam, base, [note(sam, "must roll back")]),
      { kind: "remove", id: secret, base: "obsolete" },
    ],
    409,
  );
  assert.deepEqual(await projection(db), snapshot);
  assert.deepEqual(await rows(db, "roll back"), []);
  base = await s.change(items(sam, base, [note(sam, "Dolphin", "formatted")]));
  assert.equal((await rows(db, "olph")).length, 1);
  assert.deepEqual(await rows(db, "Signal"), []);
  base = await s.change(items(sam, base, [], [rich.id]));
  assert.deepEqual(await rows(db, "Dolphin"), []);
  base = await s.change(items(sam, base, [note(sam, "Dolphin", "formatted")]));
  base = await s.change({ kind: "remove", id: sam, base });
  assert.deepEqual(await rows(db, "Dolphin"), []);
  await s.change({ kind: "restore", id: sam, base });
  const correct = await projection(db),
    hits = await rows(db, "Dol");
  assert.equal(hits.length, 1);
  await checkIndex(db);
  await rebuildText(db);
  assert.deepEqual(await projection(db), correct);
  assert.deepEqual(await rows(db, "Dol"), hits);
  const tokens = await projection(db);
  await grants([]);
  assert.deepEqual(await rows(db, "Dol"), []);
  assert.deepEqual(await projection(db), tokens);
  await checkIndex(db);
});

test("a failed projection rebuild rolls back the search data and its PostgreSQL index", async (t) => {
  const { db } = await published(t);
  const before = await projection(db);
  assert(before.some((f) => f.field === "report"));
  const oid = async () =>
    (await db.query("SELECT 'fragment_infix'::regclass::oid AS id")).rows[0].id;
  const original = await oid();
  await db.query(
    "ALTER TABLE fragments ADD CONSTRAINT reject_rebuild CHECK (field <> 'report') NOT VALID",
  );
  await assert.rejects(rebuildText(db), { code: "23514", constraint: "reject_rebuild" });
  assert.deepEqual(await projection(db), before);
  assert.equal(await oid(), original);
  await checkIndex(db);
  await db.query("ALTER TABLE fragments DROP CONSTRAINT reject_rebuild");
  await rebuildText(db);
  assert.notEqual(await oid(), original);
  assert.deepEqual(await projection(db), before);
  await checkIndex(db);
});

type Example = {
  id: string;
  time: number;
  analysis: string;
  title: string;
  report: string[];
  own: string;
  shared: string;
};
const literal = 'Dolphins "100%_*" Straße CAFÉ';
async function corpus(db: Store) {
  const cases: Example[] = [];
  await atomic(db, async () => {
    await db.query("INSERT INTO analyses VALUES('None','start')");
    for (let i = 0; i < 530; i++) {
      const id = "p" + String(i).padStart(3, "0"),
        time = Math.floor(i / 3) + 10;
      const analysis = i >= 240 ? "None" : "VIB-17";
      const title = i === 2 ? "Dolphin display" : "Duplicate";
      const text = i < 23 || i >= 240 ? [literal, literal] : ["Dol", "phin", "Common"];
      const shared = i === 4 ? "Shared Dolphin" : "";
      const own = i === 6 || i >= 30 ? "Private Dolphin " + i : "";
      await addReport(db, id, analysis, time);
      await db.query("UPDATE pages SET title=$1 WHERE id=$2", [title, id]);
      await reportText(db, id, title, id + "-one", text);
      for (const [layer, msg] of [
        ["shared", shared],
        ["private", own],
      ] as const) {
        if (!msg) continue;
        await db.query(
          "INSERT INTO layers(page,id,author,label,audience,name,folded,version,created) VALUES($1,$2,$3,'Sam',$2,$2,$2,'one',1)",
          [id, layer, staff.Sam],
        );
        await noteText(db, id, layer, note(layer, msg));
      }
      cases.push({ id, time, analysis, title, report: text, shared, own });
    }
  });
  return cases;
}
// Derive expectations from fixture strings and membership, independent of
// either SQL path, fragment projection, recency merging or cursor handling.
function oracle(cases: Example[], query: string, who: string) {
  const lower = (value: string) => value.normalize("NFC").toLowerCase().replaceAll("ß", "ss");
  const match = (text: string) => lower(text).includes(lower(query.trim()));
  const result = [];
  for (const row of [...cases].sort((a, b) => b.time - a.time || a.id.localeCompare(b.id))) {
    if (who === "Jo" || row.analysis !== "VIB-17") continue;
    const notes = who === "Sam" ? [row.own, row.shared] : [row.shared];
    const best = notes.find(match);
    const field = match(row.title) ? "title" : best ? "note" : "report";
    const excerpt = field === "title" ? row.title : best || row.report.find(match);
    if (excerpt)
      result.push([row.id, field, excerpt, field === "report" ? row.id + "-one" : undefined]);
  }
  return result;
}
test("both search paths, short scans, pagination and excerpts agree with the independent oracle", async (t) => {
  const { db, client, signIn } = await serviceFixture(t);
  const data = await corpus(db);
  for (const who of ["Sam", "Mei", "Both", "Jo"]) {
    const read = client(await signIn(who));
    assert.deepEqual(
      (await read("/search", { query: "  " })).json().rows,
      (await read("/pages")).json().rows,
    );
    for (const query of [
      " oLpH ",
      "Dolphin",
      "ph",
      "%",
      "*",
      "_",
      '"',
      '"100%_*"',
      "strasse",
      "Cafe\u0301",
      "common",
      "rare-miss",
    ]) {
      let after: string | null = null;
      const seen = [],
        sizes = [];
      do {
        const res = await read("/search", { query, ...(after && { after }) });
        assert.match(
          String(res.headers["server-timing"]),
          /directory;dur=.*queue;dur=.*database;dur=/,
        );
        const view: Listing<Hit> = res.json();
        sizes.push(view.rows.length);
        for (const row of view.rows) seen.push([row.id, row.field, row.excerpt, row.revision]);
        after = view.after;
        assert(sizes.length < 30);
      } while (after);
      assert.deepEqual(seen, oracle(data, query, who), who + " " + query);
      if (who === "Both" && query === "Dolphin") assert.deepEqual(sizes, [20, 3]);
    }
  }
});
test("cursors bind the permitted view, session and query, never a colleague's private activities", async (t) => {
  const { db, client, signIn, dir } = await serviceFixture(t);
  await corpus(db);
  const read = client(await signIn("Mei")),
    other = client(await signIn("Both"));
  const query = "Dolphin";
  const { rows: initial, after } = (await read("/search", { query })).json();
  await other("/search", { query, after }, 409);
  await read("/search", { query: "olph", after }, 409);
  const restarted = client(await signIn("Mei"));
  await restarted("/search", { query, after }, 409);
  const before = (await read("/search", { query, after })).json();
  await atomic(db, async () => changed(db, "p006", staff.Sam!, 5000));
  assert.deepEqual((await read("/search", { query })).json().rows, initial);
  assert.deepEqual((await read("/search", { query, after })).json(), before);
  assert.equal((await rows(db, query))[0]!.id, "p006");
  await atomic(db, async () => changed(db, "p006", "", 5001));
  await read("/search", { query, after }, 409);
  const current = (await read("/search", { query })).json();
  dir.groups.Mei = [];
  await read("/search", { query, after: current.after }, 409);
  const cancelled = new Int32Array(new SharedArrayBuffer(4));
  Atomics.store(cancelled, 0, 1);
  await assert.rejects(() => search(db, reader("Sam"), { query: "q" }, cancelled), {
    code: "busy",
  });
});

test("a real correction or process restart invalidates old views and a result can never open after withdrawal", async (t) => {
  const { s, first, report, db, app, database, history, dir } = await published(t);
  await atomic(db, async () => {
    for (let n = 0; n < 25; n++) {
      const id = "s" + n;
      await addReport(db, id, "VIB-17", n + 1);
      await reportText(db, id, "Bearing vibration", id + "-one", ["Bearing"]);
    }
  });
  const query = "Bearing",
    get = async () => (await s.read("/search", { query })).json().after;
  const after = await get();
  assert(after);
  await report("Revised", first);
  await s.read("/search", { query, after }, 409);
  const fresh = await get();
  await app.close();
  const next = await repositoryServer({ database, history, tenant, provider: dir.provider });
  t.after(() => next.close());
  dir.config.person = "Sam";
  const user = await login(next);
  const r = await next.inject({
    method: "POST",
    url: "/api/v2/search",
    cookies: user.cookies,
    headers: user.headers,
    payload: { query, after: fresh },
  });
  assert.equal(r.statusCode, 409);
  dir.groups.Sam = [];
  assert.equal(
    (await next.inject({ url: "/api/v2/pages/vib", cookies: user.cookies, headers: user.headers }))
      .statusCode,
    404,
  );
});
