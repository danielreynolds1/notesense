import assert from "node:assert/strict";
import test from "node:test";
import { label, line } from "../../web/tests/fixtures/mixed";
import { decodeItem, encodeItem, encodePage } from "../../web/src/storage/document";
import { createPage } from "../../web/src/model/page";
import { noteFragments, titleFragment } from "../src/fragments";

test("only committed rich text enters the projection, with stable block boundaries", () => {
  const item = decodeItem({
    ...label,
    doc: {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { align: "left", level: 1 },
          content: [
            { type: "text", text: "Dol" },
            { type: "text", text: "phin", marks: [{ type: "bold" }] },
          ],
        },
        {
          type: "bullet_list",
          content: [
            {
              type: "list_item",
              content: [
                {
                  type: "paragraph",
                  attrs: { align: "left" },
                  content: [
                    { type: "text", text: "Dol" },
                    { type: "hard_break" },
                    { type: "text", text: "phin" },
                  ],
                },
                {
                  type: "ordered_list",
                  attrs: { order: 1 },
                  content: [
                    {
                      type: "list_item",
                      content: [
                        {
                          type: "paragraph",
                          attrs: { align: "left" },
                          content: [{ type: "text", text: "Nested" }],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
  });
  const text = noteFragments("notes", encodeItem(item));
  assert.deepEqual(
    text.map((t) => t.text),
    ["Dolphin", "Dol", "phin", "Nested"],
  );
  assert.deepEqual(
    text.map((t) => t.part),
    [0, 1, 2, 3],
  );
  assert.notEqual(
    text[0]!.source,
    noteFragments("notes", encodeItem({ ...item, id: "other" }))[0]!.source,
  );
  assert.deepEqual(noteFragments("notes", encodeItem(line)), []);
  const editor = { page: createPage("p", "l"), title: "Marine biology", draft: item };
  const saved = encodePage(editor, encodeItem);
  assert.equal(titleFragment(saved.title).text, "Marine biology");
  assert.equal(
    saved.page.layers.flatMap((l) => l.items.flatMap((i) => noteFragments(l.id, i))).length,
    0,
  );
});
