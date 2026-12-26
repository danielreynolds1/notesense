import { expect, test } from "vitest";
import { initialiseEditor, reduceEditor, type EditorAction } from "../../src/editor/reducer";
import { currentBrush } from "../../src/editor/tools";
import { appendLayer, createPage } from "../../src/model/page";
import { highlight, label, line } from "../fixtures/mixed";

const page = appendLayer(createPage("p", "notes"), "review");
const initial = initialiseEditor(page);
const pen = reduceEditor(initial, { type: "tool/select", tool: "pen" });
const press = { type: "ink/start", id: "a", layerId: "review", tool: "pen", touch: false } as const;
const release = {
  type: "ink/draw",
  id: "a",
  points: [
    { x: 1, y: 2 },
    { x: -10, y: 0 },
  ],
} as const;

test("only the original eligible layer, input tool and gesture can commit", () => {
  expect(reduceEditor(pen, { ...press, layerId: "notes" })).toBe(pen);
  expect(reduceEditor(pen, { ...press, tool: "highlighter" })).toBe(pen);
  const hidden = reduceEditor(pen, { type: "layer/toggle", id: "review" });
  expect(reduceEditor(hidden, press)).toBe(hidden);
  const started = reduceEditor(pen, press);
  expect(reduceEditor(started, { ...press, id: "other" })).toBe(started);
  expect(reduceEditor(started, { type: "ink/cancel", id: "old" })).toBe(started);
  const cancelled = reduceEditor(started, { type: "ink/cancel", id: "a" });
  expect(cancelled).toEqual(pen);
  expect(reduceEditor(cancelled, release)).toBe(cancelled);
  const next = reduceEditor(cancelled, { ...press, id: "b" });
  expect(reduceEditor(next, release)).toBe(next);
  const changed = reduceEditor(next, { type: "tool/width", width: 4 });
  const done = reduceEditor(changed, { ...release, id: "b" });
  const stroke = done.page.layers[1]?.items[0];
  expect(stroke?.kind === "stroke" && stroke.brush).toBe(pen.tools.pen);
  expect(done.activeEdit).toBeNull();
  expect(done.tools.pen.width).toBe(4);
});

test("drawing once and sweeping several strokes commit twice and preserve interleaved text", () => {
  let state = initialiseEditor({
    ...page,
    layers: page.layers.map((layer) =>
      layer.id === "review" ? { ...layer, items: [line, label, highlight] } : layer,
    ),
  });
  const actions: EditorAction[] = [
    { type: "tool/select", tool: "pen" },
    press,
    release,
    release,
    { type: "tool/select", tool: "eraser" },
    { ...press, tool: "eraser", id: "sweep" },
    { type: "ink/erase", id: "sweep", ids: new Set(["line", "label", "highlight", "line"]) },
  ];
  const changes = [];
  for (const action of actions) {
    const next = reduceEditor(state, action);
    if (next.page !== state.page) changes.push(next.page.layers[1]?.items);
    state = next;
  }
  expect(changes.map((items) => items?.map((item) => item.id))).toEqual([
    ["line", "label", "highlight", "a"],
    ["label", "a"],
  ]);
  expect(changes[1]?.[0]).toBe(label);
  expect(changes[1]?.[1]).toBe(changes[0]?.[3]);
});

test("two strokes and one sweep give three replayable page updates with intact prior arrays", () => {
  const actions: EditorAction[] = [
    press,
    release,
    { ...press, id: "b" },
    { ...release, id: "b" },
    { type: "tool/select", tool: "eraser" },
    { ...press, tool: "eraser", id: "sweep" },
    { type: "ink/erase", id: "sweep", ids: new Set(["b", "a"]) },
    { ...press, tool: "eraser", id: "empty" },
    { type: "ink/erase", id: "empty", ids: new Set() },
  ];
  let state = pen;
  const changes = [];
  for (const action of actions) {
    const next = reduceEditor(state, action);
    expect(reduceEditor(state, action)).toEqual(next);
    if (state.page !== next.page) {
      changes.push(next.page);
      expect(reduceEditor(next, action)).toBe(next);
    }
    state = next;
  }
  expect(changes.map((p) => p.layers[1]?.items.map((item) => item.id))).toEqual([
    ["a"],
    ["a", "b"],
    [],
  ]);
  expect(changes[1]?.layers[1]?.items[0]).toBe(changes[0]?.layers[1]?.items[0]);
  expect(state.page.layers[0]).toBe(page.layers[0]);
  expect(state.view).toBe(pen.view);
});

test("the session starts in Pan with touch off and retains independent brush settings", () => {
  expect(initial.tools).toMatchObject({ selected: "pan", drawWithTouch: false });
  expect(currentBrush(initial.tools)).toBeNull();
  expect(initial.activeEdit).toBeNull();
  expect(reduceEditor(initial, { ...press, tool: "pan" })).toBe(initial);
  expect(currentBrush(pen.tools)).toMatchObject({ width: 2, opacity: 1 });
  const started = reduceEditor(pen, press);
  const changes: EditorAction[] = [
    { type: "tool/colour", colour: "blue" },
    { type: "tool/width", width: 4 },
  ];
  const updated = changes.reduce(reduceEditor, started);
  expect(updated.activeEdit?.brush).toBe(pen.tools.pen);
  expect(currentBrush(updated.tools)).toMatchObject({ colour: "blue", width: 4 });
  const highlight = reduceEditor(updated, { type: "tool/select", tool: "highlighter" });
  expect(highlight.activeEdit).toBeNull();
  expect(currentBrush(highlight.tools)).toMatchObject({ width: 12, opacity: 0.3 });
  const back = reduceEditor(highlight, { type: "tool/select", tool: "pen" });
  expect(currentBrush(back.tools)).toBe(updated.tools.pen);
  expect(back.page).toBe(page);
  expect(back.view).toBe(initial.view);
});

test("touch needs explicit opt-in and turning it off cancels a finger edit", () => {
  const tap = { ...press, touch: true };
  expect(reduceEditor(pen, tap)).toBe(pen);
  const enabled = reduceEditor(pen, { type: "tool/touch", enabled: true });
  const drawing = reduceEditor(enabled, tap);
  expect(drawing.activeEdit?.touch).toBe(true);
  expect(reduceEditor(drawing, { type: "tool/touch", enabled: false })).toEqual(pen);
});

const interruptions: Record<string, EditorAction[]> = {
  visibility: [
    { type: "layer/toggle", id: "review" },
    { type: "layer/toggle", id: "review" },
  ],
  protection: [
    { type: "layer/lock", id: "review", locked: true },
    { type: "layer/lock", id: "review", locked: false },
  ],
  selection: [
    { type: "layer/select", id: "notes" },
    { type: "layer/select", id: "review" },
  ],
  addition: [{ type: "layer/add", id: "new" }],
  deletion: [{ type: "layer/deleteConfirmed", id: "review" }],
  tool: [
    { type: "tool/select", tool: "pan" },
    { type: "tool/select", tool: "pen" },
  ],
  resize: [{ type: "view/resize", size: { width: 600, height: 400 } }],
  zoom: [{ type: "view/zoom", direction: "out" }],
};

test.each(Object.entries(interruptions))(
  "%s cancels drawing and erasing immediately",
  (_, actions) => {
    const interrupted = actions.reduce(reduceEditor, reduceEditor(pen, press));
    expect(interrupted.activeEdit).toBeNull();
    expect(reduceEditor(interrupted, release)).toBe(interrupted);
    expect(interrupted.page.layers.every((layer) => layer.items.length === 0)).toBe(true);

    const drawn = reduceEditor(reduceEditor(pen, press), release);
    const eraser = reduceEditor(drawn, { type: "tool/select", tool: "eraser" });
    const sweep = reduceEditor(eraser, { ...press, tool: "eraser", id: "s" });
    expect(sweep.activeEdit?.id).toBe("s");
    const stopped = actions.reduce(reduceEditor, sweep);
    expect(stopped.activeEdit).toBeNull();
    expect(reduceEditor(stopped, { type: "ink/erase", id: "s", ids: new Set(["a"]) })).toBe(
      stopped,
    );
  },
);

test("renaming and moving an eligible layer preserve the original gesture", () => {
  const started = reduceEditor(pen, press);
  const actions: EditorAction[] = [
    { type: "layer/rename", id: "review", name: "Observations" },
    { type: "layer/move", id: "review", placement: { targetId: "notes", side: "below" } },
    { type: "layer/toggle", id: "notes" },
    { type: "view/resize", size: pen.view.size },
  ];
  const moved = actions.reduce(reduceEditor, started);
  expect(moved.activeEdit).toBe(started.activeEdit);
  const done = reduceEditor(moved, release);
  expect(done.page.layers[0]).toMatchObject({
    id: "review",
    name: "Observations",
    items: [{ id: "a" }],
  });
  expect(done.page.layers[1]?.items).toEqual([]);
});
