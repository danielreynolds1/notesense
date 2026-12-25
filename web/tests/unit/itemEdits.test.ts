import { assert, expect, test } from "vitest";
import { initialiseEditor, reduceEditor, type EditorAction } from "../../src/editor/reducer";
import { deleteItems, moveItems, resizeItem } from "../../src/model/itemEdits";
import { setLayerLocked, toggleLayer, type NoteItem } from "../../src/model/page";
import { sketches, sketch, arrow, labelA, highlightA } from "../fixtures/sketches";

const ids = new Set([sketch.id, labelA.id, highlightA.id]);
const delta = { x: 40, y: -15 };
const start = {
  type: "selection/start",
  layerId: "notes",
  id: "choose",
  operation: "select",
} as const;
const chosen = (
  [
    { type: "tool/select", tool: "select" },
    { type: "layer/select", id: "notes" },
    start,
    { type: "selection/set", id: "choose", ids },
  ] as EditorAction[]
).reduce(reduceEditor, initialiseEditor(sketches));
const undo = { type: "history/replay", direction: "undo" } as const;
const redo = { type: "history/replay", direction: "redo" } as const;

test("a group translation preserves widths, point spacing and all interleaved paint positions", () => {
  const moved = moveItems(sketches, "notes", ids, delta);
  expect(moved.layers[1]).toBe(sketches.layers[1]);
  const before = sketches.layers[0]?.items;
  const after = moved.layers[0]?.items;
  assert.isDefined(before);
  assert.isDefined(after);
  expect(after.map((item) => item.id)).toEqual(before.map((item) => item.id));
  for (const [index, original] of before.entries()) {
    const next: NoteItem | undefined = after[index];
    assert.isDefined(next);
    if (!ids.has(original.id)) {
      expect(next).toBe(original);
      continue;
    }
    expect(next.bounds.left - original.bounds.left).toBe(40);
    expect(next.bounds.right - original.bounds.right).toBe(40);
    expect(next.bounds.top - original.bounds.top).toBe(-15);
    expect(next.bounds.bottom - original.bounds.bottom).toBe(-15);
    if (original.kind === "stroke" && next.kind === "stroke") {
      expect(next.brush).toBe(original.brush);
      expect(next.points).toEqual(original.points.map(({ x, y }) => ({ x: x + 40, y: y - 15 })));
    } else {
      assert(next.kind === "text" && original.kind === "text");
      expect(next.doc).toBe(original.doc);
    }
  }
  expect(after[1]).toBe(arrow);
  expect(before[0]).toBe(sketch);
});

test("no changes on a stale, incomplete, protected, empty or invalid set", () => {
  for (const page of [
    sketches,
    toggleLayer(sketches, "notes"),
    setLayerLocked(sketches, "notes", true),
  ]) {
    for (const layerId of ["missing", "review", "notes"]) {
      const stale = new Set(["sketch", "missing"]);
      expect(moveItems(page, layerId, stale, delta)).toBe(page);
      expect(deleteItems(page, layerId, stale)).toBe(page);
      if (page === sketches && layerId === "notes") continue;
      expect(moveItems(page, layerId, ids, delta)).toBe(page);
      expect(deleteItems(page, layerId, ids)).toBe(page);
    }
  }
  expect(moveItems(sketches, "notes", new Set(), delta)).toBe(sketches);
  expect(deleteItems(sketches, "notes", new Set())).toBe(sketches);
  for (const x of [0, Number.NaN, Infinity]) {
    expect(moveItems(sketches, "notes", ids, { x, y: 0 })).toBe(sketches);
  }
  for (const changes of [
    { right: -49 },
    { bottom: -40 },
    { left: -80 },
    { right: Infinity },
    { top: -100 },
  ]) {
    expect(
      resizeItem(sketches, "notes", { ...labelA, bounds: { ...labelA.bounds, ...changes } }),
    ).toBe(sketches);
  }
});

test("move and delete each transfer one step, recovering all mixed slots on a double Undo", () => {
  const moving = reduceEditor(chosen, { ...start, id: "move", operation: "move" });
  expect(reduceEditor(moving, { type: "selection/delete" })).toBe(moving);
  expect(reduceEditor(moving, { type: "selection/move", id: "wrong", delta })).toBe(moving);
  const moved = reduceEditor(moving, { type: "selection/move", id: "move", delta });
  expect(moved.selection).toBe(chosen.selection);
  expect(moved.history.undo).toHaveLength(1);
  const deleted = reduceEditor(moved, { type: "selection/delete" });
  expect(deleted.page.layers[0]?.items.map((item) => item.id)).toEqual([
    "arrow",
    "second",
    "labelB",
  ]);
  expect(deleted.history.undo).toHaveLength(2);
  expect(deleted.selection).toBeNull();
  const restore = reduceEditor(deleted, undo);
  expect(restore.page).toEqual(moved.page);
  const original = reduceEditor(restore, undo);
  expect(original.page).toEqual(sketches);
  sketches.layers[0]?.items.forEach((item, index) =>
    expect(original.page.layers[0]?.items[index]).toBe(item),
  );
  expect(reduceEditor(reduceEditor(original, redo), redo).page).toEqual(deleted.page);
});

test("a mixed set cannot be resized and a clamped or stationary move keeps Redo", () => {
  expect(reduceEditor(chosen, { ...start, operation: "resize" })).toBe(chosen);
  const deleted = reduceEditor(chosen, { type: "selection/delete" });
  const restored = reduceEditor(deleted, undo);
  const selected = reduceEditor(reduceEditor(restored, start), {
    type: "selection/set",
    id: "choose",
    ids: new Set(["labelA"]),
  });
  const resizing = reduceEditor(selected, { ...start, operation: "resize" });
  const resized = reduceEditor(resizing, { type: "selection/resize", id: "choose", box: labelA });
  const moving = reduceEditor(resized, { ...start, operation: "move" });
  const result = reduceEditor(moving, {
    type: "selection/move",
    id: "choose",
    delta: { x: 0, y: 0 },
  });
  expect(result.page).toBe(restored.page);
  expect(result.history).toBe(restored.history);
});
