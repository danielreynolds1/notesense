import { expect, test } from "vitest";
import { initialiseEditor, reduceEditor } from "../../src/editor/reducer";
import {
  editTarget,
  layerRows,
  navigationReadout,
  projectedItems,
} from "../../src/editor/selectors";
import { appendLayer, createPage } from "../../src/model/page";
import { createViewport, fit } from "../../src/model/viewport";

const page = appendLayer(createPage("page", "lower"), "upper");
const state = initialiseEditor(page);

test("the panel is front to back and leaves paint order intact", () => {
  expect(layerRows(state)).toEqual([
    {
      id: "upper",
      name: "Layer 2",
      selected: true,
      canDelete: true,
      visible: true,
      locked: false,
      moveUp: undefined,
      moveDown: { targetId: "lower", side: "below" },
    },
    {
      id: "lower",
      name: "Layer 1",
      selected: false,
      canDelete: true,
      visible: true,
      locked: false,
      moveUp: { targetId: "upper", side: "above" },
      moveDown: undefined,
    },
  ]);
  expect(page.layers.map((layer) => layer.id)).toEqual(["lower", "upper"]);
  expect(editTarget(state)).toBe(page.layers[1]);
});

test("only unlocked rows with another note layer can be removed", () => {
  const hidden = reduceEditor(state, { type: "layer/toggle", id: "lower" });
  const locked = reduceEditor(hidden, { type: "layer/lock", id: "upper", locked: true });
  expect(layerRows(locked).map((row) => row.canDelete)).toEqual([false, true]);
  const last = reduceEditor(hidden, { type: "layer/deleteConfirmed", id: "upper" });
  expect(layerRows(last)[0]).toMatchObject({
    id: "lower",
    selected: true,
    visible: false,
    locked: false,
    canDelete: false,
  });
});

test("moving the back row up reverses paint order at the same projected coordinates", () => {
  const bounds = { left: -5, top: -5, right: 5, bottom: 5 };
  const scene = initialiseEditor({
    ...page,
    layers: page.layers.map((layer) => ({ ...layer, items: [{ id: layer.id, bounds }] })),
  });
  const before = reduceEditor(scene, { type: "view/resize", size: { width: 600, height: 400 } });
  const placement = layerRows(before)[1]?.moveUp;
  if (!placement) throw new Error("Missing move up");
  const after = reduceEditor(before, { type: "layer/move", id: "lower", placement });
  expect(layerRows(after).map((row) => row.id)).toEqual(["lower", "upper"]);
  expect(layerRows(after)[0]?.moveDown).toEqual({ targetId: "upper", side: "below" });
  expect(projectedItems(after)).toEqual(projectedItems(before).toReversed());
  expect(after.selectedLayerId).toBe("upper");
});

test("a lock blocks edits without changing selection or redirecting edits", () => {
  const locked = reduceEditor(state, { type: "layer/lock", id: "upper", locked: true });
  const hidden = reduceEditor(locked, { type: "layer/toggle", id: "upper" });
  const unlocked = reduceEditor(hidden, { type: "layer/lock", id: "upper", locked: false });
  for (const step of [locked, hidden, unlocked]) {
    expect(editTarget(step)).toBeUndefined();
    expect(step.selectedLayerId).toBe("upper");
    expect(step.view).toBe(state.view);
  }
  expect(layerRows(hidden)[0]).toMatchObject({ selected: true, visible: false, locked: true });
  expect(editTarget(reduceEditor(unlocked, { type: "layer/toggle", id: "upper" }))?.id).toBe(
    "upper",
  );
});

test("a hidden selection has no fallback target", () => {
  const hidden = reduceEditor(state, { type: "layer/toggle", id: "upper" });
  expect(editTarget(hidden)).toBeUndefined();
  expect(layerRows(hidden)[0]).toMatchObject({ selected: true, visible: false });
  const shown = reduceEditor(hidden, { type: "layer/toggle", id: "upper" });
  expect(editTarget(shown)?.id).toBe("upper");
});

test("the readout rounds for display without rounding page positions", () => {
  const view = { ...state.view, centre: { x: -1.875, y: 0.25 }, zoom: 1.234 };
  expect(navigationReadout(view)).toMatchObject({ x: -2, y: 0, percentage: 123 });
  expect(view.centre).toEqual({ x: -1.875, y: 0.25 });
});

test("projection retains partial marks, clips off-screen marks and skips hidden layers", () => {
  const scene = initialiseEditor({
    ...page,
    layers: page.layers.map((layer) => ({
      ...layer,
      items: [
        { id: "partial", bounds: { left: -26, top: 2, right: -15, bottom: 4 } },
        { id: "far", bounds: { left: 28, top: 0, right: 30, bottom: 4 } },
      ],
    })),
  });
  expect(projectedItems(scene)).toEqual([]);
  const view = { ...scene.view, size: { width: 100, height: 60 }, zoom: 2 };
  const visible = { ...scene, view };
  const items = projectedItems(visible);
  const locked = reduceEditor(visible, { type: "layer/lock", id: "upper", locked: true });
  expect(projectedItems(locked).map(({ layerId }) => layerId)).toEqual(["lower", "upper"]);
  expect(items.map(({ layerId }) => layerId)).toEqual(["lower", "upper"]);
  expect(items[0]).toMatchObject({
    position: { x: -2, y: 34 },
    size: { width: 22, height: 4 },
  });
  const hidden = reduceEditor(visible, { type: "layer/toggle", id: "upper" });
  expect(projectedItems(hidden)).toEqual([items[0]]);
});

test("fit keeps a positive zoom readout even across a million page units", () => {
  const view = fit(createViewport({ width: 1000, height: 700 }), {
    left: -500000,
    top: -500000,
    right: 500000,
    bottom: 500000,
  });
  expect(navigationReadout(view).percentage).toBe(0.065);
});
