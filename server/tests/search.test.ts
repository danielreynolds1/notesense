import assert from "node:assert/strict";
import test from "node:test";
import { library } from "./pages";
import { temporary } from "./helpers";
import { create, lesson, white, write } from "./writes";
import { issuer, login, service } from "./connected";
import { isolated, request } from "./isolation";
import { preconditions, type Hit } from "../../web/src/sync/protocol";
import { label } from "../../web/tests/fixtures/mixed";
import { createPage, updateLayer } from "../../web/src/model/page";
import { publish } from "../src/publication";
import { search, trigrams } from "../src/search";
import { fold } from "../src/normalise";
import { openLibrary } from "../src/database";

test("literal short, long and special input agrees with a direct Unicode oracle", async (t) => {
  const { db, epoch } = library(temporary(t));
  try {
    const long = "abcdefghijk".repeat(40);
    const titles = [
      "Dolphin",
      "100%_Ocean",
      "DELTA",
      "dol-olp-lph-phi-hin",
      "cafe\u0301",
      "Straße",
      "𐐀𐐂𐐃",
      "😀🌍🐬",
      "AND OR NOT",
      'x"y',
      '"""',
      "a b c",
      "aaaaa",
      "aaaa",
      "a.b*?",
      "a_b",
      long,
      long.slice(1),
    ];
    for (const [i, title] of titles.entries())
      await publish(db, write(epoch, "item" + i, null, white(title)), i + 1);
    for (const query of [
      "olp",
      "oLpH",
      "Dolphin",
      "ol",
      "h",
      "%",
      "100%",
      "_",
      "café",
      "cafe",
      "STRASSE",
      "𐐨𐐪𐐫",
      "😀🌍🐬",
      " AND ",
      'x"y',
      '"""',
      "a b",
      "aaaa",
      "aaaaa",
      "a.b*?",
      "a_b",
      long,
      "x".repeat(1000),
    ]) {
      const expected = titles.filter((t) => fold(t).includes(fold(query.trim()))).toReversed();
      assert.deepEqual(
        search(db, { query }).rows.map((r) => r.title),
        expected,
        query,
      );
    }
    assert.equal(trigrams("🐬😀"), null);
    assert.throws(() => search(db, { query: "   " }), { code: "invalid" });
    assert.throws(() => search(db, { query: "ph" }, new Int32Array([1])), { code: "busy" });
  } finally {
    db.close();
  }
});

test("one match per page, title then note then worksheet, only the latest imported edition", async (t) => {
  const { db, epoch } = library(temporary(t));
  try {
    const make = (id: string, withNote: boolean) => {
      const page = createPage(id, "notes", lesson("Answer"));
      return withNote
        ? updateLayer(page, "notes", (l) => ({ ...l, items: [label, { ...label, id: "repeat" }] }))
        : page;
    };
    for (const id of ["title", "note", "worksheet"]) {
      const page = make(id, id !== "worksheet");
      await publish(
        db,
        await create(db, epoch, { page, title: id === "title" ? "Answer" : "Identical" }),
        1,
      );
    }
    const result = search(db, { query: "answer" });
    assert.deepEqual(
      result.rows.map((r) => [r.id, r.field, r.edition]),
      [
        ["note", "note", undefined],
        ["title", "title", undefined],
        ["worksheet", "worksheet", "one"],
      ],
    );
    assert.equal(result.after, null);
  } finally {
    db.close();
  }
});

test("cursor traversal covers every distinct ID, ignoring expired snapshots and different queries", async (t) => {
  const root = temporary(t);
  const { db, epoch, owner } = library(root);
  try {
    const expected = Array.from({ length: 51 }, (_, i) => "id" + String(i).padStart(3, "0"));
    for (const id of expected.toReversed()) {
      const patch = white("same same same");
      patch.layers[0]!.put = [label];
      patch.layers[0]!.order = [label.id];
      await publish(db, write(epoch, id, null, patch), 5);
    }
    for (const query of ["same", "answer", "a", "am"]) {
      const found: Hit[] = [];
      let page = search(db, { query });
      for (;;) {
        found.push(...page.rows);
        if (!page.after) break;
        assert.equal(page.rows.length, 20);
        page = search(db, { query, after: page.after });
      }
      assert.deepEqual(
        found.map((p) => p.id),
        expected,
      );
    }
    const { after } = search(db, { query: "same" });
    assert.throws(() => search(db, { query: "other", after: after! }), { code: "cursor" });
    const other = library(root, "B");
    try {
      assert.throws(() => search(other.db, { query: "same", after: after! }), { code: "cursor" });
    } finally {
      other.db.close();
    }
    const concurrent = openLibrary(root, owner);
    await publish(concurrent, write(epoch, "new", null, white("same")), 6);
    concurrent.close();
    assert.throws(() => search(db, { query: "same", after: after! }), { code: "cursor" });
    assert.equal(search(db, { query: "same" }).rows[0]!.id, "new");
  } finally {
    db.close();
  }
});

test("older matches survive recent-window and byte budget cutoffs", async (t) => {
  const { db, epoch } = library(temporary(t));
  try {
    await publish(db, write(epoch, "old", null, white("Rare Dolphin")), 1);
    for (let i = 0; i < 110; i++)
      await publish(db, write(epoch, "new" + i, null, white("Common")), i + 2);
    assert.equal(search(db, { query: "olph" }).rows[0]?.id, "old");
    await publish(db, write(epoch, "huge", null, white("o".repeat(400_000))), 200);
    assert.equal(search(db, { query: "olph" }).rows[0]?.id, "old");
    assert.equal(search(db, { query: "omm" }).rows.length, 20);
  } finally {
    db.close();
  }
});

test("search requests never mix owners or turn an error into a miss", async (t) => {
  const idp = await issuer();
  const app = service(temporary(t), idp);
  try {
    const a = await login(app);
    idp.config.subject = "Bob";
    const b = await login(app);
    const first = write(a.account.epoch, "p", null, white("Dolphin"));
    const put = await request(app, a, {
      url: "/api/v1/pages/p",
      method: "PUT",
      headers: preconditions(first.command),
      payload: first.patch!,
    });
    assert.equal(put.statusCode, 200);
    const route = { url: "/api/v1/search", method: "POST" as const, payload: { query: "olph" } };
    await isolated(app, a, b, route);
    assert.deepEqual((await request(app, b, route)).json(), { rows: [], after: null });
    const hit = await request(app, a, route);
    assert.equal(hit.headers["cache-control"], "private, no-store");
    assert.equal(hit.json().rows[0].excerpt, "Dolphin");
    assert.equal((await request(app, a, { ...route, payload: { query: "" } })).statusCode, 422);
  } finally {
    await app.close();
    await idp.close();
  }
});
