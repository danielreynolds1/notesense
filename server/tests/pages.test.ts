import { test } from "node:test";
import assert from "node:assert/strict";
import { codecExamples } from "../../web/tests/fixtures/codec";
import { decodePage, encodeItem, encodePage } from "../../web/src/storage/document";
import { materialise, unpack } from "../../web/src/sync/content";
import { eraseStrokes } from "../../web/src/model/page";
import { openLibrary } from "../src/database";
import { readObject, readPage } from "../src/pages";
import { library, seedPage } from "./pages";
import { temporary } from "./helpers";

test("restart, recover two same-title formats, and edit one item independently", async (t) => {
  const root = temporary(t);
  const { db, owner } = library(root);
  const { valid } = codecExamples();
  for (const data of valid) await seedPage(db, decodePage(data));
  db.close();
  const reopened = openLibrary(root, owner, "read");
  try {
    for (const data of valid) {
      const { head, manifest, items } = readPage(reopened, data.page.id);
      const revisions = manifest.page.background.map((e) =>
        unpack(e, (file) => readObject(reopened, head.id, head.version, file.id)),
      );
      const restored = materialise(manifest, items, revisions);
      assert.deepEqual(structuredClone(encodePage(restored, encodeItem)), data);
      assert.notEqual(
        eraseStrokes(restored.page, "notes", new Set(["sketch", "line"])),
        restored.page,
      );
      assert.deepEqual(Object.keys(restored).sort(), ["page", "title"]);
    }
  } finally {
    reopened.close();
  }
});
