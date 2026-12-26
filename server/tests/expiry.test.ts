import test from "node:test";
import assert from "node:assert/strict";
import { createPage } from "../../web/src/model/page";
import { library } from "./pages";
import { temporary } from "./helpers";
import { create, lesson, write, white } from "./writes";
import { publish } from "../src/publication";
import { expire, maintain } from "../src/maintenance";
import { readObject, readPage } from "../src/pages";
import { checkIndex } from "../src/projection";
import { stage, sha256 } from "../src/uploads";

test("delayed expiry is fenced, purges only its own bytes and retires an identity permanently", async (t) => {
  const { db, epoch } = library(temporary(t));
  try {
    const createFirst = await create(db, epoch);
    const page = await publish(db, createFirst, 1);
    const copy = await publish(
      db,
      await create(db, epoch, {
        page: createPage("copy", "notes", lesson("Dolphin")),
        title: "Copy",
      }),
      2,
    );
    const first = await publish(db, write(epoch, page.id, page.version, null, "trash"), 3);
    const live = await publish(db, write(epoch, page.id, first.version, null, "restore"), 4);
    assert.equal(expire(db, page.id, first.generation, first.expiresAt!), false);
    const edited = await publish(
      db,
      write(epoch, page.id, live.version, { formatVersion: 2, title: "Changed", layers: [] }),
      first.expiresAt!,
    );
    const second = await publish(
      db,
      write(epoch, page.id, edited.version, null, "trash"),
      first.expiresAt! + 1,
    );
    const expiry = second.expiresAt!;
    const staged = {
      id: "stage",
      page: page.id,
      edition: "other",
      bytes: 1,
      digest: sha256("x"),
      kind: "source" as const,
    };
    stage(db, staged, 0, Buffer.from("x"), expiry - 1);
    maintain(db, expiry - 1);
    assert.equal(db.prepare("SELECT count(*) AS n FROM revisions WHERE page='page'").get()!.n, 2);
    maintain(db, expiry);
    maintain(db, expiry + 1000);
    for (const table of ["revisions", "items", "editions", "resources", "fragments", "anchors"]) {
      assert.equal(
        db.prepare("SELECT count(*) AS n FROM " + table + " WHERE page='page'").get()!.n,
        0,
      );
    }
    assert.equal(db.prepare("SELECT count(*) AS n FROM events WHERE action='expire'").get()!.n, 1);
    assert.deepEqual(await publish(db, createFirst, expiry), page);
    await assert.rejects(publish(db, write(epoch, page.id, null, white("Recreate")), expiry), {
      code: "retired",
    });
    await assert.rejects(
      publish(db, write(epoch, page.id, second.version, null, "restore"), expiry),
      { code: "missing" },
    );
    await assert.rejects(
      publish(db, write(epoch, page.id, page.version, { formatVersion: 2, layers: [] }), expiry),
      { code: "missing" },
    );
    assert.throws(() => stage(db, staged, 0, Buffer.from("x"), expiry), { code: "retired" });
    assert.throws(() => readPage(db, page.id), { code: "missing" });
    const original = readPage(db, copy.id);
    const asset = original.manifest.page.background[0]!.assets[0]!.file;
    assert.equal(readObject(db, copy.id, copy.version, asset.id).length, asset.bytes);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM lookup WHERE lookup MATCH 'dol'").get()!.n,
      1,
    );
    checkIndex(db);
  } finally {
    db.close();
  }
});
