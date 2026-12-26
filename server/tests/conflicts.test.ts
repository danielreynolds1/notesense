import { test } from "node:test";
import assert from "node:assert/strict";
import { updateLayer, appendLayer, createPage } from "../../web/src/model/page";
import { attachItems } from "../../web/src/model/itemEdits";
import { createTextBox } from "../../web/src/model/text";
import { encodeItem } from "../../web/src/storage/document";
import { labelA, sketch, arrow } from "../../web/tests/fixtures/sketches";
import type { Patch } from "../../web/src/sync/protocol";
import { publish } from "../src/publication";
import { readPage } from "../src/pages";
import { library } from "./pages";
import { temporary } from "./helpers";
import { create, lesson, write } from "./writes";

const page = updateLayer(
  appendLayer(createPage("p", "notes", lesson("First")), "review"),
  "notes",
  (layer) => ({ ...layer, items: [labelA, sketch] }),
);
const editText = (text: string) =>
  encodeItem(
    createTextBox(labelA.id, labelA.bounds, {
      type: "doc",
      content: [{ type: "paragraph", attrs: { align: "left" }, content: [{ type: "text", text }] }],
    }),
  );
const attached = attachItems(page, "notes", new Set([labelA.id]), "one", "bearing-rms");
const added = (id: string, index: number): Patch => ({
  formatVersion: 2,
  layers: [{ id, put: [encodeItem(arrow)], insert: [[index, arrow.id]] }],
});
const changed = (text: string): Patch => ({
  formatVersion: 2,
  layers: [{ id: "notes", put: [editText(text)] }],
});
const cases: [string, Patch, Patch][] = [
  ["different layers", added("notes", 2), added("review", 0)],
  ["simultaneous text", changed("Tablet"), changed("Laptop")],
  [
    "reorder and removal",
    { formatVersion: 2, layers: [{ id: "notes", order: [sketch.id, labelA.id] }] },
    { formatVersion: 2, layers: [{ id: "notes", remove: [sketch.id] }] },
  ],
  [
    "worksheet and anchor",
    { formatVersion: 2, layers: [] },
    {
      formatVersion: 2,
      layers: [{ id: "notes", put: [encodeItem(attached.layers[0]!.items[0]!)] }],
    },
  ],
];
for (const [name, left, right] of cases)
  for (const reverse of [false, true])
    test(name + " with " + (reverse ? "tablet" : "laptop") + " first", async (t) => {
      const { db, epoch } = library(temporary(t));
      t.after(() => db.close());
      const base = await publish(db, await create(db, epoch, { page, title: "Class" }), 1);
      const a = structuredClone(left);
      if (name === "worksheet and anchor") {
        assert.ok(attached.layers[0]!.items[0]!.binding);
        const replacement = await create(
          db,
          epoch,
          { page: createPage("p", "notes", lesson("Next", "two")), title: "Class" },
          2,
        );
        a.append = replacement.patch!.append!;
      }
      const first = write(epoch, page.id, base.version, reverse ? right : a);
      const second = write(epoch, page.id, base.version, reverse ? a : right);
      const accepted = await publish(db, first, 3);
      const before = readPage(db, page.id);
      await assert.rejects(publish(db, second, 4), { code: "stale" });
      assert.deepEqual(await publish(db, first, 5), accepted);
      assert.deepEqual(readPage(db, page.id), before);
      assert.equal(before.head.version, accepted.version);
      assert.equal(db.prepare("SELECT count(*) AS n FROM receipts").get()!.n, 2);
    });
