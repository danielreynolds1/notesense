import { createStroke } from "../../src/model/ink";
import { createPage, type Page } from "../../src/model/page";
import { createTextBox, type TextDocument } from "../../src/model/text";
import { strokeIn } from "./stroke";

export const explanation: TextDocument = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 2, align: "center" },
      content: [{ type: "text", text: "Signal" }],
    },
    {
      type: "paragraph",
      attrs: { align: "left" },
      content: [
        {
          type: "text",
          text: "First",
          marks: [{ type: "bold" }, { type: "colour", attrs: { colour: "#6446d6" } }],
        },
        { type: "hard_break" },
        { type: "text", text: "Last line" },
      ],
    },
  ],
};
export const label = createTextBox(
  "label",
  { left: 40, top: 10, right: 200, bottom: 110 },
  explanation,
);
export const line = strokeIn("line", { left: -120, top: -20, right: -80, bottom: 20 });
export const highlight = createStroke(
  "highlight",
  { tool: "highlighter", colour: "#facc15", width: 10, opacity: 0.3 },
  [
    { x: 50, y: 20 },
    { x: 190, y: 20 },
  ],
);

export function mixedPage(): Page {
  return {
    ...createPage("page", "findings"),
    layers: [
      { id: "notes", name: "Notes", visible: true, locked: false, items: [line] },
      { id: "findings", name: "Findings", visible: true, locked: true, items: [label, highlight] },
      {
        id: "hidden",
        name: "Draft",
        visible: false,
        locked: false,
        items: [
          createTextBox(
            "distant",
            { left: 4500, top: -1000, right: 4680, bottom: -900 },
            explanation,
          ),
        ],
      },
    ],
  };
}
