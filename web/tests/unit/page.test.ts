import { expect, test } from "vitest";
import {
  appendLayer,
  appendStroke,
  createPage,
  eraseStrokes,
  moveLayer,
  removeLayer,
  renameLayer,
  setLayerLocked,
  toggleLayer,
  visibleLayers,
} from "../../src/model/page";
import { strokeIn } from "../fixtures/stroke";

const mark = (id: string) => strokeIn(id, { left: 0, top: 0, right: 6, bottom: 6 });

test("adding and erasing strokes copy one layer and retain survivors in paint order", () => {
  const initial = appendLayer(appendStroke(createPage("p", "notes"), "notes", mark("a")), "review");
  const strokes = ["a", "b", "c", "d"].map(mark);
  const page = strokes.reduce((p, stroke) => appendStroke(p, "review", stroke), initial);
  const erased = eraseStrokes(page, "review", new Set(["c", "a", "missing"]));
  expect(initial.layers[1]?.items).toEqual([]);
  expect(page.layers[1]?.items).toEqual(strokes);
  expect(erased.layers[0]).toBe(initial.layers[0]);
  expect(erased.layers[1]?.items).toEqual([strokes[1], strokes[3]]);
  expect(erased.layers[1]?.items[0]).toBe(strokes[1]);
  expect(erased.background).toBe(initial.background);
});

test("invalid or ineffective stroke edits keep the original page", () => {
  const page = appendStroke(createPage("p", "notes"), "notes", mark("a"));
  expect(appendStroke(page, "notes", mark("a"))).toBe(page);
  expect(eraseStrokes(page, "notes", new Set(["other"]))).toBe(page);
  expect(eraseStrokes(page, "notes", new Set())).toBe(page);
  for (const id of ["missing", "background"]) {
    expect(appendStroke(page, id, mark("b"))).toBe(page);
    expect(eraseStrokes(page, id, new Set(["a"]))).toBe(page);
  }
  const hidden = toggleLayer(page, "notes");
  for (const restricted of [
    hidden,
    setLayerLocked(page, "notes", true),
    setLayerLocked(hidden, "notes", true),
  ]) {
    expect(appendStroke(restricted, "notes", mark("b"))).toBe(restricted);
    expect(eraseStrokes(restricted, "notes", new Set(["a"]))).toBe(restricted);
  }
});

test("a new page has one empty note layer above the separate white background", () => {
  const page = createPage("page", "notes");
  expect(page.id).toBe("page");
  expect(page.background).toEqual({ kind: "white" });
  expect(page.layers).toEqual([
    { id: "notes", name: "Layer 1", visible: true, locked: false, items: [] },
  ]);
  expect(createPage("page", "notes")).toEqual(page);
});

test("new layers appear at the front without disturbing earlier layers", () => {
  const page = toggleLayer(createPage("page", "one"), "one");
  const result = appendLayer(appendLayer(page, "two"), "three");
  expect(result.layers.map(({ name }) => name)).toEqual(["Layer 1", "Layer 2", "Layer 3"]);
  expect(visibleLayers(result).map(({ id }) => id)).toEqual(["two", "three"]);
  expect(result.layers[0]).toBe(page.layers[0]);
  expect(page.layers).toHaveLength(1);
  expect(result.background).toBe(page.background);
});

test("hiding and restoring coincident items preserves data and order", () => {
  const bounds = { left: 0, top: -5, right: 10, bottom: 8 };
  const blank = appendLayer(createPage("page", "below"), "above");
  const page = {
    ...blank,
    layers: blank.layers.map((layer) => ({ ...layer, items: [strokeIn(layer.id, bounds)] })),
  };
  const lowerOnly = toggleLayer(page, "above");
  const hidden = toggleLayer(lowerOnly, "below");
  expect(visibleLayers(lowerOnly)).toEqual([page.layers[0]]);
  expect(visibleLayers(hidden)).toEqual([]);
  expect(hidden.layers[1]?.items).toBe(page.layers[1]?.items);
  expect(toggleLayer(toggleLayer(hidden, "above"), "below")).toEqual(page);
  expect(page.layers.every((layer) => layer.visible)).toBe(true);
});

test("locks protect a layer independently of its visibility", () => {
  const page = appendLayer(createPage("page", "base"), "notes");
  const locked = setLayerLocked(page, "notes", true);
  expect(page.layers[1]?.locked).toBe(false);
  expect(locked.layers[0]).toBe(page.layers[0]);
  expect(locked.layers[1]?.items).toBe(page.layers[1]?.items);
  expect(locked.layers[1]).toMatchObject({ visible: true, locked: true });
  expect(setLayerLocked(locked, "notes", true)).toBe(locked);
  expect(setLayerLocked(locked, "background", false)).toBe(locked);

  const hidden = toggleLayer(locked, "notes");
  expect(hidden.layers[1]).toMatchObject({ visible: false, locked: true });
  expect(setLayerLocked(hidden, "notes", false).layers[1]).toMatchObject({
    visible: false,
    locked: false,
  });
});

test("renaming a hidden locked layer changes only its name", () => {
  const base = setLayerLocked(toggleLayer(createPage("page", "a"), "a"), "a", true);
  const page = appendLayer(base, "b");
  const renamed = renameLayer(page, "a", " Notes ");
  expect(renamed.layers[0]).toEqual({ ...page.layers[0], name: "Notes" });
  expect(renamed.layers[0]?.items).toBe(page.layers[0]?.items);
  expect(renamed.layers[1]).toBe(page.layers[1]);
  expect(renamed.background).toBe(page.background);
  expect(page.layers[0]?.name).toBe("Layer 1");
});

test("moving relative to another layer preserves items and the order of all other layers", () => {
  const base = ["c", "b", "a"].reduce(appendLayer, createPage("page", "d"));
  const page = {
    ...base,
    layers: base.layers.map((layer) => ({
      ...layer,
      items: [strokeIn(layer.id, { left: 1, top: 2, right: 4, bottom: 6 })],
    })),
  };
  const first = moveLayer(page, "d", { targetId: "a", side: "above" });
  expect(first.layers.map((layer) => layer.id)).toEqual(["c", "b", "a", "d"]);
  expect(first.layers[3]?.items).toBe(page.layers[0]?.items);
  expect(first.layers[0]).toBe(page.layers[1]);
  expect(first.background).toBe(page.background);
  const last = moveLayer(first, "d", { targetId: "c", side: "below" });
  expect(last).toEqual(page);
  expect(page.layers.map((layer) => layer.id)).toEqual(["d", "c", "b", "a"]);

  const swapped = moveLayer(page, "b", { targetId: "c", side: "below" });
  expect(swapped.layers.map((layer) => layer.id)).toEqual(["d", "b", "c", "a"]);
  expect(moveLayer(swapped, "b", { targetId: "c", side: "above" })).toEqual(page);
});

test("invalid moves and moves to the current gap preserve page identity", () => {
  const page = appendLayer(createPage("page", "a"), "b");
  for (const id of ["missing", "background"]) {
    expect(moveLayer(page, id, { targetId: "a", side: "above" })).toBe(page);
    expect(moveLayer(page, "b", { targetId: id, side: "below" })).toBe(page);
  }
  expect(moveLayer(page, "a", { targetId: "a", side: "above" })).toBe(page);
  expect(moveLayer(page, "a", { targetId: "b", side: "below" })).toBe(page);
  expect(moveLayer(page, "b", { targetId: "a", side: "above" })).toBe(page);
});

test("locked, missing, background and final note layers cannot be removed", () => {
  const one = createPage("page", "a");
  expect(removeLayer(one, "a")).toBe(one);
  const hidden = toggleLayer(one, "a");
  expect(removeLayer(hidden, "a")).toBe(hidden);
  const locked = setLayerLocked(appendLayer(one, "b"), "b", true);
  for (const id of ["b", "absent", "background"]) {
    expect(removeLayer(locked, id)).toBe(locked);
  }
  expect(removeLayer(setLayerLocked(locked, "b", false), "b")).toEqual(one);
});

test("removing a hidden layer removes its marks, keeps survivors and frees the number", () => {
  const base = appendLayer(appendLayer(createPage("page", "a"), "b"), "c");
  const page = toggleLayer(
    {
      ...base,
      layers: base.layers.map((layer) => ({
        ...layer,
        items: [strokeIn(layer.id, { left: 1, top: 1, right: 3, bottom: 3 })],
      })),
    },
    "b",
  );
  const result = removeLayer(page, "b");
  expect(page.layers).toHaveLength(3);
  expect(result.layers.flatMap((layer) => layer.items.map((item) => item.id))).toEqual(["a", "c"]);
  expect(result.layers[0]).toBe(page.layers[0]);
  expect(result.layers[1]).toBe(page.layers[2]);
  expect(result.background).toBe(page.background);
  expect(appendLayer(result, "next").layers.at(-1)).toMatchObject({
    id: "next",
    name: "Layer 2",
    visible: true,
    locked: false,
    items: [],
  });
});

test("unknown targets and duplicate IDs leave the page alone", () => {
  const page = createPage("page", "one");
  expect(toggleLayer(page, "background")).toBe(page);
  expect(appendLayer(page, "one")).toBe(page);
});
