import { createStroke, type Brush } from "../../src/model/ink";
import { appendLayer, createPage, updateLayer } from "../../src/model/page";
import { createTextBox } from "../../src/model/text";

const pen: Brush = { tool: "pen", opacity: 1, colour: "#232333", width: 4 };
const marker: Brush = { tool: "highlighter", opacity: 0.3, colour: "#ffda00", width: 6 };
export const sketch = createStroke("sketch", pen, [
  { x: -90, y: -30 },
  { x: -90, y: 0 },
  { x: -60, y: 0 },
  { x: -60, y: -30 },
]);
export const arrow = createStroke("arrow", pen, [
  { x: -95, y: -15 },
  { x: 65, y: -15 },
  { x: 60, y: -20 },
]);
export const highlightA = createStroke("underline", marker, [
  { x: -45, y: -2 },
  { x: 10, y: -2 },
]);
export const labelA = createTextBox(
  "labelA",
  { left: -50, top: -30, right: 20, bottom: -7.609375 },
  {
    type: "doc",
    content: [
      { type: "paragraph", attrs: { align: "left" }, content: [{ type: "text", text: "Label A" }] },
    ],
  },
);
const second = createStroke("second", pen, [
  { x: 70, y: -30 },
  { x: 95, y: 0 },
]);
const labelB = createTextBox(
  "labelB",
  { left: 65, top: 5, right: 135, bottom: 27.390625 },
  {
    type: "doc",
    content: [
      { type: "paragraph", attrs: { align: "left" }, content: [{ type: "text", text: "Label B" }] },
    ],
  },
);
export const sketchItems = [sketch, arrow, highlightA, labelA, second, labelB];
export const sketches = updateLayer(
  appendLayer(
    updateLayer(createPage("p", "notes"), "notes", (layer) => ({ ...layer, items: sketchItems })),
    "review",
  ),
  "review",
  (layer) => ({ ...layer, items: [{ ...sketch, id: "above" }] }),
);
