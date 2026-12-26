import { expect, test } from "vitest";
import {
  initialiseEditor,
  reduceEditor,
  type EditorAction,
  type EditorState,
} from "../../src/editor/reducer";
import {
  displayTarget,
  editTarget,
  missingAnchors,
  projectedLayers,
} from "../../src/editor/selectors";
import { eraserPath } from "../../src/model/eraser";
import { enclosedIds, itemAt, textAt } from "../../src/model/selection";
import { pair, three, trace100, trace200 } from "../fixtures/editions";
import { appendRevision, createPage, updateLayer } from "../../src/model/page";
import { createTextBox } from "../../src/model/text";
import { labelA, sketch } from "../fixtures/sketches";
import { revision } from "../fixtures/background";
import { historyStep } from "../../src/editor/history";

const visit = (id: string): EditorAction => ({ type: "view/revision", id });
const ready = reduceEditor(initialiseEditor(three), {
  type: "view/resize",
  size: { width: 500, height: 300 },
});
function act(state: EditorState, ...actions: EditorAction[]) {
  return actions.reduce(reduceEditor, state);
}
test("the same translated layer drives clipping, taps, lasso, rectangle, text and eraser even in fallback", () => {
  for (const id of ["r2", "r3"]) {
    const state = reduceEditor(ready, visit(id));
    const displayed = displayTarget(state)!;
    const old = { x: -90, y: -30 },
      now = { x: 910, y: 970 };
    expect(displayed).toBe(displayTarget(state));
    expect(itemAt(displayed, old)).toBeUndefined();
    expect(itemAt(displayed, now)?.id).toBe(sketch.id);
    expect(textAt(displayed, { x: 970, y: 980 })?.id).toBe(labelA.id);
    expect(textAt(displayed, { x: -30, y: -20 })).toBeUndefined();
    const strokes = displayed.items.filter((i) => i.kind === "stroke");
    expect(eraserPath(strokes, old, 1).ids().size).toBe(0);
    expect(eraserPath(strokes, now, 1).ids()).toEqual(new Set([sketch.id]));
    expect(
      enclosedIds(displayed, {
        kind: "rectangle",
        bounds: { left: 800, top: 800, right: 1100, bottom: 1100 },
      }),
    ).toEqual(pair);
    expect(
      enclosedIds(displayed, {
        kind: "lasso",
        points: [
          { x: 800, y: 800 },
          { x: 1100, y: 800 },
          { x: 1100, y: 1100 },
          { x: 800, y: 1100 },
        ],
      }),
    ).toEqual(pair);
    expect(projectedLayers(state)[0]!.items.map((x) => x.item.id)).toEqual(["arrow"]);
    const panned = reduceEditor(state, { type: "view/pan", displacement: { x: -1000, y: -1000 } });
    expect(displayTarget(panned)).toBe(displayed);
    expect(projectedLayers(panned)[0]!.items[0]!.item).toBe(displayed.items[0]);
    expect(editTarget(state)?.items[0]?.bounds).toEqual(sketch.bounds);
    expect(missingAnchors(state)).toHaveLength(id === "r3" ? 2 : 0);
  }
});
test("Fit includes locked fallback items, omits hidden layers and never uses the report extent", () => {
  const locked = act(
    ready,
    { type: "layer/lock", id: "notes", locked: true },
    { type: "view/fit" },
  );
  expect(locked.view.centre).toEqual({ x: (-97 + 1020) / 2, y: (-22 + 1002) / 2 });
  expect(missingAnchors(locked)).toHaveLength(2);
  expect(displayTarget(locked)).toBeUndefined();
  const hidden = act(locked, { type: "layer/toggle", id: "notes" }, { type: "view/fit" });
  expect(missingAnchors(hidden)).toHaveLength(0);
  expect(hidden.view.centre).toEqual({ x: 0, y: 0 });
  expect(hidden.view.zoom).toBe(1);
});

const choose = (s: EditorState, ids: ReadonlySet<string> = pair) =>
  act(
    s,
    { type: "tool/select", tool: "select" },
    { type: "selection/start", operation: "select", id: "gesture", layerId: "notes" },
    { type: "selection/set", id: "gesture", ids },
  );
const attach = (s: EditorState, key: string | null): EditorAction => ({
  type: "selection/attach",
  selection: s.selection!,
  revisionId: s.revisionId!,
  key,
});

test("attachment is explicit, applies atomically to the live selection and keeps its displayed geometry", () => {
  const all = new Set([...pair, "arrow"]);
  const chosen = choose(reduceEditor(ready, visit("r2")), all);
  const action = attach(chosen, "other");
  expect(displayTarget(chosen)?.items[2]?.binding).toBeUndefined();
  const changed = reduceEditor(chosen, action);
  expect(changed.page.layers[0]?.items.map((i) => i.binding?.key)).toEqual([
    "other",
    "other",
    "other",
  ]);
  expect(displayTarget(changed)?.items.map((i) => i.bounds)).toEqual(
    displayTarget(chosen)?.items.map((i) => i.bounds),
  );
  expect(reduceEditor(changed, attach(changed, "other"))).toBe(changed);
  const fallback = choose(reduceEditor(changed, visit("r3")));
  const detached = reduceEditor(fallback, attach(fallback, null));
  expect(missingAnchors(detached).map((x) => x.item.id)).toEqual(["arrow"]);
  for (const state of [
    choose(chosen, new Set(["arrow"])),
    act(chosen, visit("r1"), visit("r2")),
    reduceEditor(chosen, { type: "layer/lock", id: "notes", locked: true }),
    reduceEditor(chosen, { type: "layer/toggle", id: "notes" }),
  ])
    expect(reduceEditor(state, action)).toBe(state);
  const stale = { ...chosen, selection: { layerId: "notes", ids: new Set(["arrow", "gone"]) } };
  expect(reduceEditor(stale, attach(stale, "other"))).toBe(stale);
});
test("one mixed drag rebases attached items separately and leaves ordinary ink independent", () => {
  const chosen = choose(reduceEditor(ready, visit("r2")), new Set([...pair, "arrow"]));
  const moved = act(
    chosen,
    { type: "selection/start", operation: "move", id: "move", layerId: "notes" },
    { type: "selection/move", id: "move", delta: { x: 30, y: -20 } },
  );
  const xs = (s: EditorState) => displayTarget(s)!.items.map((i) => i.bounds.left);
  expect(xs(moved)).toEqual([938, 980, -67]);
  expect(xs(reduceEditor(moved, visit("r1")))).toEqual([-62, -20, -67]);
  expect(moved.page.layers[0]!.items.map((i) => i.binding?.reference)).toEqual([
    "r2",
    "r2",
    undefined,
  ]);
});

const undo: EditorAction = { type: "history/replay", direction: "undo" };
const redo: EditorAction = { type: "history/replay", direction: "redo" };
test("Undo restores canonical slots under a different edition and respects hidden and locked targets", () => {
  const chosen = choose(ready);
  const detached = reduceEditor(chosen, attach(chosen, null));
  expect(detached.history.undo).toHaveLength(1);
  for (const protect of [
    { type: "layer/lock", id: "notes", locked: true },
    { type: "layer/toggle", id: "notes" },
  ] as const) {
    const blocked = reduceEditor(detached, protect);
    expect(historyStep(blocked, "undo")?.blocked).toBeTruthy();
    expect(reduceEditor(blocked, undo)).toBe(blocked);
  }
  const restored = act(detached, visit("r1"), undo);
  expect(restored.page).toEqual(ready.page);
  expect(restored.page.layers[0]!.items[0]).toBe(ready.page.layers[0]!.items[0]);
  const again = act(restored, {
    type: "background/append",
    revision: revision("fourth"),
    from: "r1",
    expected: restored.page.background,
  });
  expect(again.history).toBe(restored.history);
  const wrong = reduceEditor(again, attach(chosen, "other"));
  expect(wrong).toBe(again);
  const redone = act(again, visit("r2"), redo);
  expect(redone.page.layers).toEqual(detached.page.layers);
  expect(redone.revisionId).toBe("r2");
  expect(redone.page.background).toMatchObject({
    revisions: [{ id: "r1" }, { id: "r2" }, { id: "r3" }, { id: "fourth" }],
  });
});
test("an observation first attached to the corrected graph can be edited on the earlier graph", () => {
  const report = appendRevision(createPage("VIB-17", "notes", trace100), trace200);
  const label = createTextBox(
    "mount",
    { left: 620, top: 176, right: 740, bottom: 224 },
    {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { align: "left" },
          content: [
            { type: "text", text: "Check" },
            { type: "hard_break" },
            { type: "text", text: "mount" },
          ],
        },
      ],
    },
  );
  const initial = initialiseEditor(updateLayer(report, "notes", (l) => ({ ...l, items: [label] })));
  expect(initial.revisionId).toBe(trace200.id);
  const selected = choose(initial, new Set([label.id]));
  const attached = reduceEditor(selected, attach(selected, "vibration-trace"));
  const earlier = reduceEditor(attached, visit(trace100.id));
  const oldBounds = { left: 340, top: 76, right: 460, bottom: 124 };
  expect(displayTarget(earlier)?.items).toEqual([
    {
      ...label,
      bounds: oldBounds,
      binding: { key: "vibration-trace", reference: trace200.id },
    },
  ]);
  const edited = createTextBox(label.id, oldBounds, {
    type: "doc",
    content: [
      {
        type: "paragraph",
        attrs: { align: "left" },
        content: [{ type: "text", text: "Mount secure" }],
      },
    ],
  });
  const later = act(
    earlier,
    { type: "tool/select", tool: "text" },
    { type: "text/start", id: "edit", layerId: "notes", at: { x: 400, y: 100 } },
    { type: "text/finish", id: "edit", box: edited },
    visit(trace200.id),
  );
  expect(displayTarget(later)?.items).toMatchObject([{ ...label, doc: edited.doc }]);
  expect(later.page.layers[0]?.items).toHaveLength(1);
  const independent = initialiseEditor(createPage("another", "notes", trace200));
  expect(displayTarget(independent)?.items).toEqual([]);
});

test("erasing or deleting affects every revision and Undo restores the original attachments once", () => {
  const cleared = act(
    ready,
    { type: "tool/select", tool: "eraser" },
    { type: "ink/start", id: "erase", tool: "eraser", layerId: "notes", touch: false },
    { type: "ink/erase", id: "erase", ids: new Set([sketch.id]) },
  );
  const deleted = act(choose(cleared, new Set([labelA.id])), { type: "selection/delete" });
  for (const id of ["r1", "r2", "r3"]) {
    expect(displayTarget(reduceEditor(cleared, visit(id)))?.items.map((item) => item.id)).toEqual([
      labelA.id,
      "arrow",
    ]);
    expect(displayTarget(reduceEditor(deleted, visit(id)))?.items.map((item) => item.id)).toEqual([
      "arrow",
    ]);
  }
  expect(deleted.history.undo).toHaveLength(2);
  expect(missingAnchors(deleted)).toHaveLength(0);
  const back = act(deleted, visit("r1"), undo, undo);
  expect(back.page).toEqual(three);
  expect(missingAnchors(reduceEditor(back, visit("r3")))).toHaveLength(2);
});
