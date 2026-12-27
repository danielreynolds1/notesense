import { test, expect } from "vitest";
import { initialiseEditor, reduceEditor, type EditorAction } from "../../src/editor/reducer";
import { editTarget, layerRows, missingAnchors } from "../../src/editor/selectors";
import { createPage, visibleBounds, type Page, type NoteLayer } from "../../src/model/page";
import { encodeItem, encodePage } from "../../src/storage/document";
import { revision, cell } from "../fixtures/background";
import { createStroke } from "../../src/model/ink";
import { sketch, labelA } from "../fixtures/sketches";

const reader = { name: "Mei", id: "mei" };
const colleague = { id: "sam", name: "Sam" };
const base = createPage("vib", "a", revision("r", [cell(0, 0, 80)]));
const own: NoteLayer = {
  id: "mei_a",
  name: "Findings",
  visible: true,
  locked: false,
  items: [sketch, labelA],
  by: { author: reader, mine: true, audience: "private" },
};
const other: NoteLayer = {
  ...own,
  id: "sam_a",
  by: { author: colleague, mine: false, audience: "shared" },
};
const page = (...layers: NoteLayer[]): Page => ({ ...base, reader, layers });
test("an empty repository page never implies a destination or a local save", () => {
  const start = initialiseEditor(page());
  expect(editTarget(start)).toBeUndefined();
  expect(start.tools.selected).toBe("pan");
  expect(reduceEditor(start, { type: "layer/add", id: "mei_x" })).toBe(start);
  expect(reduceEditor(start, { type: "layer/add", id: "sam_x", audience: "shared" })).toBe(start);
  const selected = reduceEditor(start, { type: "layer/add", id: "mei_x", audience: "private" });
  expect(editTarget(selected)?.by).toEqual(own.by);
  expect(() => encodePage({ page: selected.page, title: "Protected" }, encodeItem)).toThrow();
  expect(
    reduceEditor(selected, {
      type: "background/append",
      revision: revision("new"),
      expected: selected.page.background,
      from: "r",
    }),
  ).toBe(selected);
  const local = initialiseEditor(base);
  expect(editTarget(local)?.id).toBe("a");
  expect(reduceEditor(local, { type: "layer/deleteConfirmed", id: "a" })).toBe(local);
});
for (const blocked of [other, { ...own, locked: true }, { ...own, visible: false }]) {
  test(
    "reject forged pointer, selection, text, attachment and removal commands on " +
      (blocked.locked ? "locked" : blocked.visible ? "another author" : "hidden") +
      " layer",
    () => {
      const { id } = blocked;
      const initial = initialiseEditor(page(blocked));
      if (blocked === other)
        expect(reduceEditor(initial, { type: "layer/select", id })).toBe(initial);
      const selection = { layerId: id, ids: new Set([sketch.id]) };
      const unsafe = { ...initial, selectedLayerId: id, selection };
      expect(editTarget(unsafe)).toBeUndefined();
      expect(layerRows(unsafe)[0]?.canDelete).toBe(false);
      const actions: EditorAction[] = [
        { type: "layer/rename", id, name: "Reassigned" },
        { type: "layer/deleteConfirmed", id },
        { type: "selection/attach", selection, key: "bearing-rms", revisionId: "r" },
        { type: "selection/delete" },
        { type: "selection/start", id: "gesture", layerId: id, operation: "move" },
        { type: "selection/move", id: "gesture", delta: { x: 5, y: 1 } },
        { type: "selection/resize", id: "gesture", box: labelA },
        { type: "text/start", id: "edit", layerId: id, itemId: labelA.id },
        { type: "text/start", id: "edit", layerId: id, at: { x: 0, y: 0 } },
        { type: "text/finish", id: "edit", box: null },
      ];
      for (const mode of ["pen", "eraser", "select", "text"] as const) {
        const state = { ...unsafe, tools: { ...unsafe.tools, selected: mode } };
        for (const action of [
          ...actions,
          { type: "ink/start", tool: mode, id: "g", layerId: id, touch: false } as const,
        ]) {
          const end = reduceEditor(state, action);
          expect(end.page).toBe(initial.page);
          expect(end.activeEdit).toBeNull();
          expect(end.text).toBeNull();
          expect(end.history).toBe(initial.history);
        }
      }
    },
  );
}
test("the only private missing anchor affects Fit, layer count and warnings only when shown to its author", () => {
  const distant = createStroke("private", sketch.brush, [{ x: 2800, y: 400 }]);
  const layer = {
    ...own,
    items: [{ ...distant, binding: { key: "removed", reference: "first" } }],
  };
  const value = {
    ...page(other, layer),
    background: {
      kind: "document" as const,
      revisions: [revision("first", [cell(0, 0, 80, "removed")]), revision("r")],
    },
  };
  const visible = initialiseEditor(value);
  expect(missingAnchors(visible)).toHaveLength(1);
  const hidden = reduceEditor(visible, { type: "layer/toggle", id: layer.id });
  expect(missingAnchors(hidden)).toHaveLength(0);
  const permitted = initialiseEditor(page(other));
  expect(layerRows(permitted)).toHaveLength(1);
  expect(missingAnchors(permitted)).toHaveLength(0);
  function fitView(state: typeof visible) {
    const sized = reduceEditor(state, { type: "view/resize", size: { width: 800, height: 640 } });
    return reduceEditor(sized, { type: "view/fit" }).view;
  }
  expect(fitView(visible).zoom).toBeLessThan(fitView(permitted).zoom);
  expect(fitView(hidden)).toEqual(fitView(permitted));
  expect(visibleBounds(hidden.page)).toEqual(visibleBounds(permitted.page));
});
