import { render } from "vitest-browser-react";
import type { Bounds } from "../../../src/model/geometry";
import { appendLayer, createPage, type Page } from "../../../src/model/page";
import { Editor } from "../../../src/ui/Editor";
import { strokeIn } from "../../fixtures/stroke";

const base = appendLayer(createPage("page", "lower"), "upper");

export function marksPage(lower: Bounds, upper: Bounds): Page {
  return {
    ...base,
    layers: base.layers.map((layer) => ({
      ...layer,
      items: [strokeIn(layer.id, layer.id === "lower" ? lower : upper)],
    })),
  };
}

const coincident = { left: 50, top: -30, right: 70, bottom: -10 };

export function renderMarks(page = marksPage(coincident, coincident)) {
  return render(
    <Editor
      initialPage={page}
      renderItem={({ id }) => (
        <div
          data-testid={id}
          style={{ width: "100%", height: "100%", background: id === "upper" ? "red" : "blue" }}
        />
      )}
    />,
  );
}

/** Sample the same screen point before and after a layer operation. */
export function markAtCentre(mark: Element) {
  const { x, y, width, height } = mark.getBoundingClientRect();
  return () => document.elementFromPoint(x + width / 2, y + height / 2);
}
