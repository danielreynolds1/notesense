import { expect, test } from "vitest";
import { initialiseEditor, reduceEditor } from "../../src/editor/reducer";
import { projectedLayers } from "../../src/editor/selectors";
import { moveLayer, type Page, visibleBounds } from "../../src/model/page";
import { createTextBox } from "../../src/model/text";
import { readDocument, textDocument } from "../../src/ui/text/schema";
import { explanation, highlight, label, line, mixedPage } from "../fixtures/mixed";

test("normalises inline styles and block defaults and rejects blank drafts", () => {
  const paragraph = {
    type: "paragraph",
    content: [{ type: "text", text: "Note", marks: [{ type: "italic" }, { type: "bold" }] }],
  };
  const doc = readDocument({ type: "doc", content: [paragraph] });
  expect(textDocument(doc)).toEqual({
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { align: "left" },
        content: [{ type: "text", text: "Note", marks: [{ type: "bold" }, { type: "italic" }] }],
      },
    ],
  });
  const whitespace = readDocument({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [{ type: "text", text: "   ", marks: [{ type: "bold" }] }, { type: "hard_break" }],
      },
    ],
  });
  expect(textDocument(whitespace)).toBeNull();
});

test("invalid marks, block attributes and box dimensions cannot reach display", () => {
  for (const mark of [
    { type: "size", attrs: { size: Infinity } },
    { type: "size", attrs: { size: -1 } },
    { type: "colour", attrs: { colour: "inherit" } },
    { type: "embed" },
  ]) {
    expect(() =>
      readDocument({
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text: "word", marks: [mark] }] }],
      }),
    ).toThrow();
  }
  expect(() =>
    readDocument({ type: "doc", content: [{ type: "paragraph", attrs: { align: "outside" } }] }),
  ).toThrow();
  expect(() => createTextBox("x", { ...label.bounds, right: 0 }, explanation)).toThrow();
  expect(() => createTextBox("x", { ...label.bounds, top: NaN }, explanation)).toThrow();
});

test("a committed mixed page round trips as data independently of the view and session", () => {
  const page = mixedPage();
  const state = initialiseEditor(page);
  const restored: Page = JSON.parse(JSON.stringify(state.page));
  expect(restored).toEqual(page);
  expect(Object.keys(restored).sort()).toEqual(["background", "id", "layers"]);
  expect(restored.layers[1]?.items).toEqual([label, highlight]);
  expect(restored.layers[2]?.items[0]?.bounds.left).toBe(4500);
  for (const item of restored.layers.flatMap((layer) => layer.items)) {
    if (item.kind === "text") expect(textDocument(readDocument(item.doc))).toEqual(item.doc);
  }
  const next = moveLayer(page, "findings", { targetId: "notes", side: "below" });
  expect(next.layers[0]?.items).toBe(page.layers[1]?.items);
  expect(next.layers[1]).toBe(page.layers[0]);
  expect(next.layers[2]).toBe(page.layers[2]);
});

test("Fit sees the full visible box after clipping, including a distant locked layer", () => {
  const page = mixedPage();
  expect(visibleBounds(page)).toEqual({ left: -120, top: -20, right: 200, bottom: 110 });
  const state = initialiseEditor(page);
  const view = { centre: { x: 223.25, y: 100 }, size: { width: 100, height: 50 }, zoom: 1.25 };
  expect(projectedLayers({ ...state, view })[1]?.items).toEqual([
    {
      item: label,
      position: { x: -179.0625, y: -87.5 },
      size: { width: 200, height: 125 },
    },
  ]);
  const away = { ...state, view: { ...view, centre: { x: 500, y: 200 } } };
  expect(projectedLayers(away).flatMap((layer) => layer.items)).toEqual([]);
  const fit = reduceEditor(away, { type: "view/fit" });
  expect(fit.view.centre).toEqual({ x: 40, y: 45 });
  expect(
    projectedLayers(fit)
      .flatMap((layer) => layer.items)
      .map((entry) => entry.item),
  ).toEqual([line, label, highlight]);
  expect(fit.page).toBe(page);
});
