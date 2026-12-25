import { appendRevision, createPage, updateLayer } from "../../src/model/page";
import { attachItems } from "../../src/model/itemEdits";
import { cell, revision } from "./background";
import { labelA, sketch, arrow } from "./sketches";

export const r1 = revision("r1", [cell(-100, -100, 200), cell(0, 0, 50, "other")]);
export const r2 = revision("r2", [cell(900, 900, 200), cell(0, 0, 120, "other")]);
export const r3 = revision("r3");
export const start = updateLayer(createPage("p", "notes", r1), "notes", (layer) => ({
  ...layer,
  items: [sketch, labelA, arrow],
}));
export const pair = new Set([sketch.id, labelA.id]);
export const two = appendRevision(attachItems(start, "notes", pair, r1.id, "Q2"), r2);
export const three = appendRevision(two, r3);
