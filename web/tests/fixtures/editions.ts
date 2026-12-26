import { appendRevision, createPage, updateLayer } from "../../src/model/page";
import { attachItems } from "../../src/model/itemEdits";
import { cell, revision } from "./background";
import { labelA, sketch, arrow } from "./sketches";
import type { Bounds } from "../../src/model/geometry";

export const r1 = revision("r1", [cell(-100, -100, 200), cell(0, 0, 50, "other")]);
export const r2 = revision("r2", [cell(900, 900, 200), cell(0, 0, 120, "other")]);
export const r3 = revision("r3");
export const start = updateLayer(createPage("p", "notes", r1), "notes", (layer) => ({
  ...layer,
  items: [sketch, labelA, arrow],
}));
export const pair = new Set([sketch.id, labelA.id]);
export const two = appendRevision(attachItems(start, "notes", pair, r1.id, "bearing-rms"), r2);
export const three = appendRevision(two, r3);

// Fix the graph rectangles independently of font metrics and image decoding.
function trace(seconds: number, bounds: Bounds) {
  const key = "vibration-trace";
  const base = revision("trace-" + seconds, [{ key, bounds }]);
  return {
    ...base,
    source: {
      ...base.source,
      name: "VIB-17.html",
      bytes: new TextEncoder().encode(`<div data-id="${key}">0 to ${seconds} s</div>`),
    },
    layout: { ...base.layout, bounds: { ...base.layout.bounds, right: 1100 } },
  };
}

export const trace100 = trace(100, { left: 100, top: 50, right: 600, bottom: 250 });
export const trace200 = trace(200, { left: 200, top: 100, right: 1000, bottom: 500 });
