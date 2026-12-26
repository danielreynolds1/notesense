import { expect, test } from "vitest";
import { prepareDocument } from "../../src/importer/client";
import { attachItems } from "../../src/model/itemEdits";
import { appendLayer, createPage, updateLayer } from "../../src/model/page";
import { frame } from "../../src/model/placement";
import { createTextBox } from "../../src/model/text";
import { request } from "../../src/storage/database";
import { savedPages } from "./savedPages";

// These are user-owned strings and source bytes from before the terminology change.
test.each([1, 2])(
  "format %i preserves original wording after an unrelated save",
  async (format) => {
    const { db, store, seed } = await savedPages();
    const source = {
      name: "Algebra worksheet.html",
      format: "html",
      bytes: new TextEncoder().encode('<title>Algebra</title>\r\n<p data-id="Q2">Question 2</p>'),
    } as const;
    const imported =
      format === 2 ? await prepareDocument(source, new AbortController().signal) : undefined;
    const note = createTextBox(
      "label",
      { left: -350, top: 35, right: -110, bottom: 59 },
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            attrs: { align: "left" },
            content: [{ type: "text", text: "Answer from the lesson" }],
          },
        ],
      },
    );
    const page = updateLayer(createPage("old", "notes", imported?.revision), "notes", (layer) => ({
      ...layer,
      name: "Answers",
      items: [note],
    }));
    const original = imported
      ? attachItems(page, "notes", new Set([note.id]), imported.revision.id, "Q2")
      : page;
    await seed(page.id, ["Algebra"], original);
    const { owner } = await store.claim(page.id);
    try {
      const base = await store.read(page.id);
      expect(base.page).toEqual(original);
      await store.save({
        base,
        token: owner!.token,
        page: appendLayer(base.page, "new"),
        title: base.title,
        editedAt: Date.now(),
        writeId: "added-layer",
      });
    } finally {
      await owner?.release();
    }

    const reopened = await store.read(page.id);
    expect(db.version).toBe(2);
    const raw = await request(
      db.transaction("revisions").objectStore("revisions").get([page.id, 2]),
    );
    expect(raw.document.formatVersion).toBe(format);
    expect(reopened.title).toBe("Algebra");
    expect(reopened.page.layers).toHaveLength(2);
    expect(reopened.page.layers[0]).toEqual(original.layers[0]);
    if (imported) {
      const view = frame(reopened.page.background)!;
      expect(view.revision.source).toEqual(source);
      const item = reopened.page.layers[0]!.items[0]!;
      expect(item.binding).toEqual({ key: "Q2", reference: imported.revision.id });
      expect(view.resolve(item)).toMatchObject({ missing: false, item: { bounds: note.bounds } });
    }
  },
);
