import { expect, test } from "vitest";
import { initialiseEditor } from "../../src/editor/reducer";
import { translateItem } from "../../src/model/placement";
import { visibleBounds } from "../../src/model/page";
import {
  decodeItem,
  decodePage,
  encodeItem,
  encodePage,
  type PageDocument,
} from "../../src/storage/document";
import { DocumentError } from "../../src/storage/validation";
import { mixedPage, line, highlight, label } from "../fixtures/mixed";

const example = {
  formatVersion: 1,
  title: "Bearing vibration",
  page: {
    id: "p1",
    background: { kind: "white" },
    layers: [
      {
        id: "n",
        name: "Notes",
        visible: true,
        locked: false,
        items: [
          {
            kind: "stroke",
            id: "s",
            brush: { tool: "pen", colour: "#232333", width: 4, opacity: 1 },
            points: [
              { x: -60.25, y: -10 },
              { x: 60, y: 10 },
            ],
          },
        ],
      },
      {
        id: "a",
        name: "Findings",
        visible: false,
        locked: true,
        items: [
          {
            kind: "text",
            id: "t",
            version: 1,
            bounds: { left: 4500, top: -1000, right: 4680, bottom: -977.609375 },
            doc: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  attrs: { align: "left" },
                  content: [{ type: "text", text: "42", marks: [{ type: "bold" }] }],
                },
              ],
            },
          },
        ],
      },
    ],
  },
} as const satisfies PageDocument;

test("format 1 round trips only the named committed page", () => {
  const named = decodePage(JSON.parse(JSON.stringify(example)));
  const state = initialiseEditor(named.page);
  const encoded = encodePage({ ...state, title: named.title }, encodeItem);
  expect(encoded).toEqual(example);
  expect(visibleBounds(named.page)).toEqual({ left: -62.25, top: -12, right: 62, bottom: 12 });
  expect(encoded.page.layers[1]?.items[0]).toEqual(example.page.layers[1].items[0]);
});

test("final stroke points are never filtered twice, even after fractional translation", () => {
  for (const original of [line, highlight, decodeItem(example.page.layers[0].items[0])]) {
    const item = translateItem(original, { x: 40 / 1.75, y: -30 / 1.75 });
    const stored = encodeItem(item);
    expect(stored).not.toHaveProperty("bounds");
    const decoded = decodeItem(JSON.parse(JSON.stringify(stored)));
    expect(encodeItem(decoded)).toEqual(stored);
    expect(decodeItem(encodeItem(decoded))).toEqual(decoded);
    for (const key of ["left", "right", "top", "bottom"] as const)
      expect(decoded.bounds[key]).toBeCloseTo(item.bounds[key], 10);
  }
});

test("full mixed layer order, hidden text, lists and line breaks survive", () => {
  const page = mixedPage();
  const numbered = {
    ...label,
    id: "list",
    doc: {
      type: "doc",
      content: [
        {
          type: "ordered_list",
          attrs: { order: 4 },
          content: [{ type: "list_item", content: [label.doc.content[1]!] }],
        },
      ],
    },
  } as const;
  const named = {
    title: "Oil pressure",
    page: {
      ...page,
      layers: page.layers.map((layer) =>
        layer.id === "findings" ? { ...layer, items: [label, highlight, numbered] } : layer,
      ),
    },
  };
  const encoded = encodePage(named, encodeItem);
  expect(decodePage(structuredClone(encoded))).toEqual(named);
  expect(encoded.page.layers[2]?.items[0]).toMatchObject({ kind: "text", bounds: { left: 4500 } });
});

function rejects(value: unknown, reason: DocumentError["reason"]) {
  try {
    decodePage(value);
  } catch (error) {
    expect(error).toBeInstanceOf(DocumentError);
    expect(error).toMatchObject({ reason });
    return;
  }
  throw new Error("Expected the document to be protected");
}

test("a newer format or unknown field is preserved instead of silently normalised", () => {
  const [notes, findings] = example.page.layers;
  const box = findings.items[0];
  const paragraph = box.doc.content[0];
  rejects({ ...example, formatVersion: 3, page: null }, "unsupported");
  rejects({ ...example, page: { ...example.page, background: { kind: "html" } } }, "unsupported");
  for (const item of [
    { ...box, version: 2 },
    { ...box, kind: "future" },
    { ...box, newField: true },
    {
      ...box,
      doc: { type: "doc", content: [{ ...paragraph, attrs: { ...paragraph.attrs, indent: 2 } }] },
    },
    {
      ...box,
      doc: {
        type: "doc",
        content: [
          { ...paragraph, content: [{ type: "text", text: "ok", marks: [{ type: "link" }] }] },
        ],
      },
    },
  ])
    rejects(
      { ...example, page: { ...example.page, layers: [notes, { ...findings, items: [item] }] } },
      "unsupported",
    );
});

test("malformed identifiers, brush values, geometry and hidden content reject the whole page", () => {
  const [notes, findings] = example.page.layers;
  const stroke = notes.items[0],
    box = findings.items[0];
  rejects({ ...example, title: "  " }, "damaged");
  for (const layers of [
    [],
    [notes, notes],
    [notes, { ...findings, name: "notes" }],
    [{ ...notes, name: "Background" }],
    [{ ...notes, id: "" }],
    [{ ...findings, items: [box, box] }],
  ])
    rejects({ ...example, page: { ...example.page, layers } }, "damaged");
  for (const item of [
    { ...stroke, points: [] },
    { ...stroke, points: [{ x: Infinity, y: -1 }] },
    ...[{ colour: "url(x)" }, { opacity: 2 }, { width: 0 }, { width: NaN }].map((b) => ({
      ...stroke,
      brush: { ...stroke.brush, ...b },
    })),
    { ...box, doc: { type: "doc", content: [] } },
    { ...box, bounds: { ...box.bounds, right: 0 } },
    { ...box, bounds: { ...box.bounds, bottom: NaN } },
    null,
  ])
    rejects(
      { ...example, page: { ...example.page, layers: [notes, { ...findings, items: [item] }] } },
      "damaged",
    );
});
