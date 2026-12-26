import { test } from "node:test";
import assert from "node:assert/strict";
import { documentPage, illustrated } from "../../web/tests/fixtures/documentPage";
import { pack } from "../../web/src/sync/content";
import { transaction } from "../src/database";
import { pin, verifyEdition } from "../src/objects";
import { stage, stagingMs } from "../src/uploads";
import { readPage } from "../src/pages";
import { library, seedPage } from "./pages";
import { temporary } from "./helpers";

test("a missing or foreign diagram, abandoned work and cancelled publication keep the readable head", async (t) => {
  const { db } = library(temporary(t));
  try {
    const { head } = await seedPage(db, { title: "Original", page: documentPage() });
    const before = readPage(db, head.id);
    const revision = illustrated("four");
    const { edition, objects } = await pack(head.id, revision, () => crypto.randomUUID());
    for (const { upload, bytes } of objects.filter((o) => o.upload.kind !== "image"))
      stage(db, upload, 0, bytes, 0);
    assert.throws(() => verifyEdition(db, head.id, edition, 1), { code: "incomplete" });
    const image = objects.find((o) => o.upload.kind === "image")!;
    stage(db, image.upload, 0, image.bytes, 0);
    assert.throws(() => verifyEdition(db, "another", edition, 1), { code: "incomplete" });
    assert.throws(() => verifyEdition(db, head.id, { ...edition, assets: [] }, 1), {
      code: "invalid",
    });
    const { uploads } = verifyEdition(db, head.id, edition, 1);
    assert.throws(
      () =>
        transaction(db, () => {
          pin(db, uploads, 1);
          throw Error("cancel");
        }),
      /cancel/,
    );
    assert.throws(() => transaction(db, () => pin(db, uploads, stagingMs)), { code: "incomplete" });
    assert.deepEqual(readPage(db, head.id), before);
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM resources WHERE expires IS NOT NULL").get()!.n,
      3,
    );
  } finally {
    db.close();
  }
});
test("unreadable source and layout bytes cannot be published", async (t) => {
  const { db } = library(temporary(t));
  try {
    const doc = illustrated();
    const { edition, objects } = await pack(
      "page",
      { ...doc, source: { ...doc.source, bytes: new Uint8Array([255]) } },
      () => crypto.randomUUID(),
    );
    for (const { upload, bytes } of objects) stage(db, upload, 0, bytes, 0);
    assert.throws(() => verifyEdition(db, "page", edition, 1), { code: "invalid" });
    db.prepare("UPDATE resources SET contents=x'aa' WHERE kind='layout'").run();
    assert.throws(() => verifyEdition(db, "page", edition, 1), { code: "invalid" });
  } finally {
    db.close();
  }
});
