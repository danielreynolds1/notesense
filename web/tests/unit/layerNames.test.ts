import { expect, test } from "vitest";
import { nextLayerName, validateLayerName } from "../../src/model/layerNames";
import {
  appendLayer,
  createPage,
  renameLayer,
  setLayerLocked,
  toggleLayer,
} from "../../src/model/page";

const layers = [
  { id: "a", name: "Notes" },
  { id: "b", name: "Answers" },
];

test("a layer can change case and keep meaningful internal spaces", () => {
  expect(validateLayerName(layers, "a", "  NOTES  ")).toEqual({ valid: true, name: "NOTES" });
  expect(validateLayerName(layers, "a", "  Week  2   ")).toEqual({ valid: true, name: "Week  2" });
});

test.each(["", "   ", " \t ", " Background ", "BACKGROUND", " AnSwErS "])(
  "rejects an empty, reserved or already used name %j",
  (name) => expect(validateLayerName(layers, "a", name).valid).toBe(false),
);

test("automatic names fill the first gap even after manual case changes", () => {
  expect(nextLayerName([])).toBe("Layer 1");
  const one = createPage("page", "a");
  const renamed = renameLayer(appendLayer(one, "b"), "b", "LAYER 3");
  const withGap = appendLayer(renamed, "c");
  expect(withGap.layers.map((layer) => layer.name)).toEqual(["Layer 1", "LAYER 3", "Layer 2"]);
  expect(nextLayerName(withGap.layers)).toBe("Layer 4");
});

test("hidden and locked names remain occupied", () => {
  const locked = setLayerLocked(createPage("page", "a"), "a", true);
  const hidden = toggleLayer(appendLayer(locked, "b"), "b");
  const page = appendLayer(hidden, "c");
  expect(page.layers[2]?.name).toBe("Layer 3");
  expect(renameLayer(page, "c", "layer 1")).toBe(page);
  expect(renameLayer(page, "c", "layer 2")).toBe(page);
});
