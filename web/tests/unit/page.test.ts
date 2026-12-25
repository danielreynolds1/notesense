import { expect, test } from "vitest";
import {
  appendLayer,
  createPage,
  renameLayer,
  setLayerLocked,
  toggleLayer,
  visibleLayers,
} from "../../src/model/page";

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
    layers: blank.layers.map((layer) => ({ ...layer, items: [{ id: layer.id, bounds }] })),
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

test("unknown targets and duplicate IDs leave the page alone", () => {
  const page = createPage("page", "one");
  expect(toggleLayer(page, "background")).toBe(page);
  expect(appendLayer(page, "one")).toBe(page);
});
