import { expect, test } from "vitest";
import {
  initialiseEditor,
  reduceEditor,
  type EditorAction,
  type EditorState,
} from "../../src/editor/reducer";
import { selectedItems } from "../../src/editor/selection";
import { editTarget } from "../../src/editor/selectors";
import { sketches } from "../fixtures/sketches";

const ready = (
  [
    { type: "layer/select", id: "notes" },
    { type: "tool/select", tool: "select" },
  ] as EditorAction[]
).reduce(reduceEditor, initialiseEditor(sketches));
const start = {
  type: "selection/start",
  operation: "select",
  id: "gesture",
  layerId: "notes",
} as const;
const end = { type: "selection/set", id: "gesture", ids: new Set(["labelA", "sketch"]) } as const;
function pick(state: EditorState, ...ids: string[]) {
  return reduceEditor(reduceEditor(state, start), { ...end, ids: new Set(ids) });
}
const chosen = pick(ready, "sketch", "labelA");

test("pick one, replace, preserve on reorder, then clear on an empty tap with no history step", () => {
  expect(chosen.selection?.ids).toEqual(end.ids);
  const one = pick(chosen, "arrow");
  expect(selectedItems(editTarget(one), one.selection).map((item) => item.id)).toEqual(["arrow"]);
  expect(one.page).toBe(ready.page);
  expect(one.history).toBe(ready.history);
  const moved = reduceEditor(one, {
    type: "layer/move",
    id: "notes",
    placement: { targetId: "review", side: "above" },
  });
  expect(moved.selection).toBe(one.selection);
  const empty = pick(moved);
  expect(empty.selection).toBeNull();
  expect(empty.history).toBe(moved.history);
  expect(empty.page).toBe(moved.page);
  expect(pick(chosen, "sketch", "above").selection).toBe(chosen.selection);
});

test("target loss clears the selection and rejects late completion even after restoration", () => {
  const hide = { type: "layer/toggle", id: "notes" } as const;
  const again = { type: "layer/select", id: "notes" } as const;
  const changes: EditorAction[][] = [
    [hide, hide],
    [
      { type: "layer/lock", id: "notes", locked: true },
      { type: "layer/lock", id: "notes", locked: false },
    ],
    [{ type: "layer/select", id: "review" }, again],
    [
      { type: "layer/deleteConfirmed", id: "notes" },
      { type: "history/replay", direction: "undo" },
      again,
    ],
  ];
  for (const actions of changes) {
    const after = actions.reduce(reduceEditor, reduceEditor(chosen, start));
    expect(after.selection).toBeNull();
    expect(after.activeEdit).toBeNull();
    expect(reduceEditor(after, end)).toBe(after);
  }
});

test("a gesture can only be released by its owner and interruption retains an eligible selection", () => {
  const pending = reduceEditor(chosen, start);
  expect(reduceEditor(pending, { ...end, id: "other" })).toBe(pending);
  expect(
    reduceEditor(pending, { type: "ink/erase", id: "gesture", ids: new Set(["sketch"]) }),
  ).toBe(pending);
  const cancel: EditorAction[] = [
    { type: "selection/cancel", id: "gesture" },
    { type: "tool/shape", shape: "lasso" },
    { type: "view/resize", size: { width: 600, height: 400 } },
  ];
  for (const action of cancel) {
    const cancelled = reduceEditor(pending, action);
    expect(cancelled.selection).toBe(chosen.selection);
    expect(cancelled.activeEdit).toBeNull();
    expect(cancelled.history).toBe(chosen.history);
    expect(reduceEditor(cancelled, end)).toBe(cancelled);
  }
});
