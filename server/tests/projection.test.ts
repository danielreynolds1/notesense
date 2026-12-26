import { test } from "node:test";
import assert from "node:assert/strict";
import { mixedPage, label, line } from "../../web/tests/fixtures/mixed";
import { illustrated } from "../../web/tests/fixtures/documentPage";
import { encodeItem } from "../../web/src/storage/document";
import { updateLayer, type Page } from "../../web/src/model/page";
import { checkIndex, project, rebuildIndex, unpublish } from "../src/projection";
import { transaction } from "../src/database";
import { payloads } from "../src/pages";
import { fixture, library, seedPage } from "./pages";
import { temporary } from "./helpers";

test("edited fragments agree with an external-content rebuild and ink never retokenises", async (t) => {
  const { db } = library(temporary(t));
  try {
    const page: Page = {
      ...mixedPage(),
      background: { kind: "document", revisions: [illustrated("one")] },
    };
    const { manifest } = await seedPage(db, { page, title: "Mathematics" });
    const all = payloads(db, manifest);
    transaction(db, () => project(db, manifest, all, ["Dolphin", "Cell"]));
    const hits = (token: string) =>
      db
        .prepare(
          `SELECT field,source,display FROM lookup JOIN fragments f ON f.id=lookup.rowid WHERE lookup MATCH ? ORDER BY field,position,part`,
        )
        .all('"' + token + '"');
    assert.equal(hits("dol").length, 1);
    assert.equal(hits("sig").length, 2);
    // No SQL row changes, including FTS shadow tables, for identical text.
    const changes = () => db.prepare("SELECT total_changes() AS n").get()!.n;
    const before = changes();
    transaction(db, () =>
      project(db, manifest, [
        ["notes", encodeItem(line)],
        ["findings", { ...label, bounds: { ...label.bounds, left: 37 } }],
      ]),
    );
    assert.equal(changes(), before);
    const next = updateLayer(page, "findings", (l) => ({
      ...l,
      items: [
        {
          ...label,
          doc: {
            type: "doc",
            content: [
              {
                type: "paragraph",
                attrs: { align: "left" },
                content: [{ type: "text", text: "Dolphin" }],
              },
            ],
          },
        },
      ],
    }));
    const updated = await fixture({
      page: {
        ...next,
        background: { kind: "document", revisions: [illustrated("one"), illustrated("two")] },
      },
      title: "Biology",
    });
    transaction(db, () => project(db, updated.manifest, updated.payloads, ["Whale"]));
    assert.equal(hits("dol").length, 1);
    assert.equal(hits("dol")[0]!.field, "note");
    assert.equal(hits("wha")[0]!.source, "two");
    assert.equal(hits("mat").length, 0);
    assert.equal(hits("sig").length, 1);
    const snapshot = () => ["mat", "bio", "dol", "wha", "sig", "cel"].map(hits);
    const expected = snapshot();
    checkIndex(db);
    // Simulate a damaged inverted index while retaining canonical text.
    db.exec("INSERT INTO lookup(lookup) VALUES('delete-all')");
    assert.throws(() => checkIndex(db));
    rebuildIndex(db);
    assert.deepEqual(snapshot(), expected);
    transaction(db, () => unpublish(db, page.id));
    assert.equal(snapshot().flat().length, 0);
    checkIndex(db);
  } finally {
    db.close();
  }
});
