import { expect, test } from "vitest";
import { historyStep, type Direction, type HistoryAction } from "../../src/editor/history";
import {
  initialiseEditor,
  reduceEditor,
  type EditorAction,
  type EditorState,
} from "../../src/editor/reducer";
import { appendLayer, createPage, updateLayer } from "../../src/model/page";
import { label, line, highlight } from "../fixtures/mixed";

const base = appendLayer(createPage("p", "one"), "two");
const page = updateLayer(base, "two", (layer) => ({
  ...layer,
  name: "Findings",
  items: [line, label, highlight],
}));
const initial = initialiseEditor(page);
const undo = { type: "history/replay", direction: "undo" } as const;
const redo = { type: "history/replay", direction: "redo" } as const;
const hide = { type: "layer/toggle", id: "two" } as const;
const lock = { type: "layer/lock", id: "two", locked: true } as const;
const other = { type: "layer/select", id: "one" } as const;
const remove = { type: "layer/deleteConfirmed", id: "two" } as const;
const add = { type: "layer/add", id: "three" } as const;
const draw: EditorAction[] = [
  { type: "tool/select", tool: "pen" },
  { type: "ink/start", id: "new", layerId: "two", tool: "pen", touch: false },
  { type: "ink/draw", id: "new", points: [{ x: 10, y: 10 }] },
];
const sweep: EditorAction[] = [
  { type: "tool/select", tool: "eraser" },
  { type: "ink/start", id: "sweep", layerId: "two", tool: "eraser", touch: false },
  { type: "ink/erase", id: "sweep", ids: new Set(["highlight", "line", "label", "line"]) },
];

function apply(state: EditorState, ...actions: EditorAction[]) {
  return actions.reduce(reduceEditor, state);
}

function confirm(state: EditorState, direction: Direction): HistoryAction {
  const step = historyStep(state, direction);
  if (!step?.removes) throw Error("Expected a removal");
  return { type: "history/replay", direction, confirmed: step.entry };
}

test("one step per draw and nonempty sweep restores the exact items around a label", () => {
  expect(initial.history).toEqual({ undo: [], redo: [] });
  expect(apply(initial, undo, redo)).toBe(initial);
  const drawn = apply(initial, ...draw);
  const erased = apply(drawn, ...sweep);
  expect(erased).toEqual(apply(initial, ...draw, ...sweep));
  expect(erased.history.undo.map((step) => step.kind)).toEqual(["content", "content"]);
  expect(erased.page.layers[1]?.items.map((item) => item.id)).toEqual(["label", "new"]);
  const miss = apply(erased, ...sweep);
  expect(miss.page).toBe(erased.page);
  expect(miss.history).toBe(erased.history);
  const restored = apply(miss, undo);
  expect(restored.history.undo).toHaveLength(1);
  expect(restored.history.redo).toHaveLength(1);
  expect(restored.page).toEqual(drawn.page);
  drawn.page.layers[1]?.items.forEach((item, i) =>
    expect(restored.page.layers[1]?.items[i]).toBe(item),
  );
  expect(restored.page.layers[0]).toBe(page.layers[0]);
  expect(apply(restored, redo).page).toEqual(erased.page);
  const empty = apply(restored, undo);
  expect(empty.page).toEqual(page);
  expect(apply(empty, redo, redo)).toEqual(erased);
  expect(initialiseEditor(erased.page).history).toEqual(initial.history);
});

test("replay rejects the wrong page, missing layer or a changed member of a set atomically", () => {
  const restored = apply(initial, ...sweep, undo, other);
  for (const stale of [
    { ...page, id: "another" },
    createPage("p", "one"),
    updateLayer(page, "two", (layer) => ({ ...layer, items: [line, label] })),
    updateLayer(page, "two", (layer) => ({
      ...layer,
      items: [line, label, { ...highlight, id: "other" }],
    })),
  ]) {
    const state = { ...restored, page: stale };
    expect(apply(state, redo)).toBe(state);
  }
});

test.each([undo, redo])(
  "$direction waits for every protection and selects the target only on retry",
  (action) => {
    const drawn = apply(initial, ...draw);
    const ready = action.direction === "undo" ? drawn : apply(drawn, undo);
    const blocked = apply(
      ready,
      other,
      hide,
      lock,
      { type: "view/zoom", direction: "in" },
      { type: "view/pan", displacement: { x: 23, y: 4 } },
    );
    expect(historyStep(blocked, action.direction)?.blocked).toBe(
      "Show and unlock Findings to " + action.direction + " Draw stroke.",
    );
    expect(apply(blocked, action)).toBe(blocked);
    const shown = apply(blocked, hide);
    expect(historyStep(shown, action.direction)?.blocked).toMatch(/^Unlock Findings/);
    expect(apply(shown, action)).toBe(shown);
    const unlocked = apply(shown, { ...lock, locked: false });
    expect(unlocked.selectedLayerId).toBe("one");
    expect(unlocked.history).toBe(ready.history);
    expect(historyStep(unlocked, action.direction)?.blocked).toBeUndefined();
    const replayed = apply(unlocked, action);
    expect(replayed.selectedLayerId).toBe("two");
    expect(replayed.view).toBe(blocked.view);
    expect(replayed.page).toEqual(action.direction === "undo" ? page : drawn.page);
    expect(apply(replayed, action)).toBe(replayed);
  },
);

test("only another committed edit, including on a different layer, replaces Redo", () => {
  const available = apply(initial, ...draw, undo);
  const changes: EditorAction[] = [
    { type: "view/resize", size: { width: 600, height: 480 } },
    { type: "view/pan", displacement: { x: 20, y: -40 } },
    { type: "view/zoom", direction: "out" },
    { type: "view/fit" },
    { type: "view/reset" },
    { type: "tool/colour", colour: "red" },
    { type: "tool/width", width: 3 },
    { type: "tool/touch", enabled: true },
    { type: "ink/start", id: "cancel", layerId: "two", tool: "pen", touch: false },
    { type: "ink/cancel", id: "cancel" },
    { type: "layer/rename", id: "two", name: "Layer 1" },
    { type: "layer/rename", id: "two", name: " Findings " },
    { type: "layer/add", id: "two" },
    { type: "layer/deleteConfirmed", id: "missing" },
    { type: "layer/move", id: "two", placement: { targetId: "one", side: "above" } },
    { type: "tool/select", tool: "eraser" },
    { type: "ink/start", id: "miss", layerId: "two", tool: "eraser", touch: false },
    { type: "ink/erase", id: "miss", ids: new Set(["label"]) },
    other,
  ];
  let state = available;
  for (const action of changes) {
    state = apply(state, action);
    expect(state.page).toBe(available.page);
    expect(state.history).toBe(available.history);
  }
  const protectedState = apply(state, hide, lock, remove);
  expect(protectedState.history).toBe(available.history);
  const branch = apply(
    protectedState,
    { type: "tool/select", tool: "pen" },
    { type: "ink/start", id: "branch", layerId: "one", tool: "pen", touch: false },
    { type: "ink/draw", id: "branch", points: [{ x: 5, y: 4 }] },
  );
  expect(branch.history.redo).toHaveLength(0);
  expect(apply(branch, redo)).toBe(branch);
  expect(apply(branch, undo).page).toEqual(protectedState.page);
});

test("structural replay changes only the affected fields, even after protection", () => {
  const renamed = apply(initial, { type: "layer/rename", id: "two", name: " Draft " });
  const moved = apply(renamed, {
    type: "layer/move",
    id: "two",
    placement: { targetId: "one", side: "below" },
  });
  const locked = apply(moved, hide, lock, other);
  const returned = apply(locked, undo, undo);
  expect(returned.page.layers[1]).toMatchObject({
    id: "two",
    visible: false,
    locked: true,
    name: "Findings",
  });
  expect(returned.selectedLayerId).toBe("one");
  expect(apply(returned, redo, redo)).toEqual(locked);
});

test("a hidden layer returns by ID with its original slots after its name has been reused", () => {
  const hidden = apply(initial, ...draw, hide);
  const deleted = apply(hidden, remove);
  const reused = apply(deleted, add, { type: "layer/rename", id: "three", name: "Findings" });
  const renamedBack = apply(reused, undo);
  const original = apply(renamedBack, confirm(renamedBack, "undo"), undo);
  expect(original.selectedLayerId).toBe("one");
  expect(original.page.layers[1]).toBe(hidden.page.layers[1]);
  expect(apply(original, undo)).toBe(original);
  expect(apply(original, hide, undo).page).toEqual(page);
  expect(apply(original, confirm(original, "redo"), redo, redo).page).toEqual(reused.page);
});

test("both removal paths need the exact current step and keep the most recent visibility", () => {
  const added = apply(initial, add, { type: "layer/toggle", id: "three" });
  expect(apply(added, undo)).toBe(added);
  const confirmed = confirm(added, "undo");
  const changed = apply(added, { type: "layer/rename", id: "three", name: "New" });
  expect(apply(changed, confirmed)).toBe(changed);
  const gone = apply(added, confirmed);
  expect(gone.selectedLayerId).toBe("two");
  const restored = apply(gone, redo);
  expect(restored.selectedLayerId).toBe("three");
  expect(restored.page.layers[2]).toBe(added.page.layers[2]);
  expect(apply(restored, confirmed)).toBe(restored);

  const back = apply(initial, remove, undo);
  const again = confirm(back, "redo");
  expect(apply(back, redo)).toBe(back);
  const locked = apply(back, lock);
  expect(apply(locked, again)).toBe(locked);
  const last = { ...back, page: createPage("p", "two") };
  expect(apply(last, again)).toBe(last);
  const missing = { ...back, page: createPage("p", "one") };
  expect(apply(missing, again)).toBe(missing);
  const hidden = apply(back, hide);
  expect(apply(hidden, again, undo).page.layers[1]).toBe(hidden.page.layers[1]);
});
