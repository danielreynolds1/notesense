import { expect, test } from "vitest";
import { initialiseEditor, reduceEditor, type EditorAction } from "../../src/editor/reducer";
import { appendLayer, createPage, updateLayer } from "../../src/model/page";
import { label, highlight } from "../fixtures/mixed";

const base = appendLayer(createPage("p", "one"), "two");
const page = updateLayer(base, "two", (layer) => ({ ...layer, items: [label, highlight] }));
const ready = reduceEditor(initialiseEditor(page), { type: "tool/select", tool: "text" });
const open = { type: "text/start", id: "draft", layerId: "two", at: { x: 70, y: 20 } } as const;
const editing = reduceEditor(ready, open);
const finish = { type: "text/finish", id: "draft", box: label } as const;
const undo = { type: "history/replay", direction: "undo" } as const;
const redo = { type: "history/replay", direction: "redo" } as const;

test("only the current session can finish its original box and select it by identity", () => {
  expect(editing.text?.original).toBe(label);
  expect(editing.selection).toBeNull();
  expect(reduceEditor(editing, { ...finish, id: "old" })).toBe(editing);
  expect(reduceEditor(editing, { ...finish, box: { ...label, id: "different" } })).toBe(editing);
  const done = reduceEditor(editing, finish);
  expect(done.history).toBe(ready.history);
  expect(done.page).toBe(page);
  expect(done.selection).toEqual({ layerId: "two", ids: new Set(["label"]) });
  expect(reduceEditor(done, finish)).toBe(done);
  const again = reduceEditor(done, { ...open, id: "next" });
  expect(reduceEditor(again, { ...finish, box: null })).toBe(again);
});

test("blank drafts and unchanged sessions keep a pending Redo, including during local history", () => {
  const cleared = reduceEditor(editing, { ...finish, box: null });
  const restored = reduceEditor(cleared, undo);
  const reopened = reduceEditor(restored, open);
  expect(reduceEditor(reopened, redo)).toBe(reopened);
  const kept = reduceEditor(reopened, finish);
  const empty = reduceEditor(kept, { ...open, id: "blank", at: { x: -200, y: -100 } });
  const done = reduceEditor(empty, { type: "text/finish", id: "blank", box: null });
  expect(done.history).toBe(restored.history);
  expect(reduceEditor(done, redo).page).toEqual(cleared.page);
});

test("loss of a target invalidates a stale finish even if the original layer returns", () => {
  const hide = { type: "layer/toggle", id: "two" } as const;
  const changes: EditorAction[][] = [
    [hide, hide],
    [
      { type: "layer/lock", id: "two", locked: true },
      { type: "layer/lock", id: "two", locked: false },
    ],
    [
      { type: "layer/select", id: "one" },
      { type: "layer/select", id: "two" },
    ],
    [{ type: "layer/deleteConfirmed", id: "two" }, undo, { type: "layer/select", id: "two" }],
  ];
  for (const actions of changes) {
    const state = actions.reduce(reduceEditor, editing);
    expect(state.text).toBeNull();
    expect(reduceEditor(state, { ...finish, box: null })).toBe(state);
    expect(state.page.layers[1]?.items).toEqual([label, highlight]);
  }
});
