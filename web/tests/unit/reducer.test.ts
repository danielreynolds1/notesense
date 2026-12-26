import { expect, test } from "vitest";
import { initialiseEditor, reduceEditor, type EditorAction } from "../../src/editor/reducer";
import { createPage } from "../../src/model/page";
import { strokeIn } from "../fixtures/stroke";

const initial = initialiseEditor(createPage("page", "one"));
const add: EditorAction = { type: "layer/add", id: "two" };

test("adding one layer selects it atomically and can be replayed", () => {
  expect(initial.selectedLayerId).toBe("one");
  const next = reduceEditor(initial, add);
  expect(next.selectedLayerId).toBe("two");
  expect(next.page.layers.map((layer) => layer.id)).toEqual(["one", "two"]);
  expect(next.view).toBe(initial.view);
  expect(reduceEditor(initial, add)).toEqual(next);
  expect(reduceEditor(next, add)).toBe(next);
  expect(initial.page.layers).toHaveLength(1);
});

test("selection does not change the page, even for a hidden layer", () => {
  const two = reduceEditor(initial, add);
  const hidden = reduceEditor(two, { type: "layer/toggle", id: "one" });
  expect(hidden.selectedLayerId).toBe("two");
  const selected = reduceEditor(hidden, { type: "layer/select", id: "one" });
  expect(selected.selectedLayerId).toBe("one");
  expect(selected.page).toBe(hidden.page);
  expect(selected.view).toBe(initial.view);
  expect(selected.page.layers[0]?.visible).toBe(false);
});

test("an invalid layer ID cannot change visibility or selection", () => {
  expect(reduceEditor(initial, { type: "layer/select", id: "background" })).toBe(initial);
  expect(reduceEditor(initial, { type: "layer/toggle", id: "missing" })).toBe(initial);
});

const measured: EditorAction = { type: "view/resize", size: { width: 800, height: 600 } };

test("wheel zoom moves the centre while the buttons preserve it", () => {
  const state = reduceEditor(initial, measured);
  const anchor = { x: 600, y: 200 };
  const wheel = reduceEditor(state, { type: "view/zoom", direction: "in", anchor });
  expect(wheel.view.centre).toEqual({ x: 40, y: -20 });
  expect(wheel.page).toBe(state.page);
  const button = reduceEditor(wheel, { type: "view/zoom", direction: "out" });
  expect(button.view.centre).toBe(wheel.view.centre);
  expect(reduceEditor(wheel, { type: "view/zoom", direction: "out", anchor })).toEqual(state);
});

const scatter = initialiseEditor({
  ...initial.page,
  layers: [
    {
      id: "notes",
      name: "Notes",
      visible: true,
      locked: false,
      items: [
        strokeIn("a", { left: -300, top: -100, right: -270, bottom: -70 }),
        strokeIn("b", { left: 90, top: 190, right: 100, bottom: 200 }),
      ],
    },
    {
      id: "hidden",
      name: "Hidden",
      visible: false,
      locked: false,
      items: [strokeIn("outlier", { left: 5000, top: 5000, right: 5001, bottom: 5001 })],
    },
  ],
});

test("deleting the selected layer selects the neighbour below even when hidden and locked", () => {
  const three = reduceEditor(reduceEditor(initial, add), { type: "layer/add", id: "three" });
  const locked = reduceEditor(three, { type: "layer/lock", id: "one", locked: true });
  const hidden = reduceEditor(locked, { type: "layer/toggle", id: "one" });
  const middle = reduceEditor(hidden, { type: "layer/select", id: "two" });
  const after = reduceEditor(middle, { type: "layer/deleteConfirmed", id: "two" });
  expect(after.selectedLayerId).toBe("one");
  expect(after.page.layers[0]).toMatchObject({ id: "one", locked: true, visible: false });
  expect(after.page.layers.map((layer) => layer.id)).toEqual(["one", "three"]);
  expect(after.view).toBe(middle.view);
});

test("deleting the bottom selection falls back above, removing another layer keeps selection", () => {
  const pending = reduceEditor(scatter, { type: "view/fit" });
  const selected = reduceEditor(pending, { type: "layer/select", id: "notes" });
  for (const before of [pending, selected]) {
    const next = reduceEditor(before, { type: "layer/deleteConfirmed", id: "notes" });
    expect(next.selectedLayerId).toBe("hidden");
    expect(next.page.layers).toEqual([scatter.page.layers[1]]);
    expect(next.pendingFit).toBe("notes");
    expect(next.view).toBe(before.view);
    const measuredPage = reduceEditor(next, measured);
    expect(measuredPage.pendingFit).toBeNull();
    expect(measuredPage.view.centre).toEqual({ x: 0, y: 0 });
  }
});

test("a stale confirmation cannot remove a newly locked layer, another ID or the last row", () => {
  const state = reduceEditor(initial, add);
  const confirmation: EditorAction = { type: "layer/deleteConfirmed", id: "two" };
  const locked = reduceEditor(state, { type: "layer/lock", id: "two", locked: true });
  expect(reduceEditor(locked, confirmation)).toBe(locked);
  const last = reduceEditor(state, confirmation);
  expect(reduceEditor(last, confirmation)).toBe(last);
  expect(reduceEditor(last, { ...confirmation, id: "one" })).toBe(last);
});

test("rename targets the requested ID and preserves the view and selection", () => {
  const state = reduceEditor(scatter, { type: "view/zoom", direction: "in" });
  const rename: EditorAction = { type: "layer/rename", id: "notes", name: "Reference" };
  const next = reduceEditor(state, rename);
  expect(next.selectedLayerId).toBe("hidden");
  expect(next.view).toBe(state.view);
  expect(next.page.layers[0]?.name).toBe("Reference");
  expect(next.page.layers[0]?.items).toBe(state.page.layers[0]?.items);
  expect(reduceEditor(next, rename)).toBe(next);
  expect(reduceEditor(state, { ...rename, id: "missing" })).toBe(state);
  for (const name of ["", " hidden ", "Background", " Notes "]) {
    expect(reduceEditor(state, { ...rename, name })).toBe(state);
  }
});

test("a hidden locked layer can move without changing its selection, items or view", () => {
  const zoomed = reduceEditor(scatter, { type: "view/zoom", direction: "in" });
  const locked = reduceEditor(zoomed, { type: "layer/lock", id: "hidden", locked: true });
  const action: EditorAction = {
    type: "layer/move",
    id: "hidden",
    placement: { targetId: "notes", side: "below" },
  };
  const moved = reduceEditor(locked, action);
  expect(moved.page.layers[0]).toBe(locked.page.layers[1]);
  expect(moved.page.layers[0]).toMatchObject({ visible: false, locked: true });
  expect(moved.selectedLayerId).toBe("hidden");
  expect(moved.view).toBe(zoomed.view);
  expect(reduceEditor(moved, action)).toBe(moved);
});

test("locking a visible layer preserves the view and selection and keeps its bounds in Fit", () => {
  const state = reduceEditor(scatter, measured);
  const action: EditorAction = { type: "layer/lock", id: "notes", locked: true };
  const locked = reduceEditor(state, action);
  expect(locked.view).toBe(state.view);
  expect(locked.selectedLayerId).toBe("hidden");
  expect(locked.page.layers[0]?.locked).toBe(true);
  expect(reduceEditor(locked, action)).toBe(locked);
  expect(reduceEditor(locked, { ...action, id: "missing" })).toBe(locked);
  expect(reduceEditor(locked, { type: "view/fit" }).view.centre).toEqual({ x: -100, y: 50 });
});

test("navigation affects only the view, including when the selected layer is hidden", () => {
  const actions: EditorAction[] = [
    measured,
    { type: "view/pan", displacement: { x: 9000, y: 8000 } },
    { type: "view/zoom", direction: "in" },
    { type: "view/fit" },
    { type: "view/reset" },
  ];
  let state = scatter;
  for (const action of actions) {
    state = reduceEditor(state, action);
    expect(state.page).toBe(scatter.page);
    expect(state.selectedLayerId).toBe("hidden");
    if (action.type === "view/fit") {
      expect(state.view.centre).toEqual({ x: -100, y: 50 });
      expect(state.view.zoom).toBeCloseTo(1.84);
    }
  }
  expect(state.view).toEqual(reduceEditor(scatter, measured).view);
  expect(reduceEditor(state, measured)).toBe(state);
});

test("a pending fit is resolved using the current visibility at the first nonzero size", () => {
  const pending = reduceEditor(scatter, { type: "view/fit" });
  expect(reduceEditor(pending, measured)).toEqual(
    reduceEditor(reduceEditor(scatter, measured), { type: "view/fit" }),
  );
  const none = reduceEditor(pending, { type: "layer/toggle", id: "notes" });
  const result = reduceEditor(none, measured);
  expect(result.view.centre).toEqual({ x: 0, y: 0 });
  expect(result.view.zoom).toBe(1);
  expect(result.pendingFit).toBeNull();
});
