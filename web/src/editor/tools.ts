import type { Brush } from "../model/ink";

export type Tool = "pan" | "text" | "select" | "eraser" | Brush["tool"];

export type Tools = Readonly<{
  selected: Tool;
  shape: "rectangle" | "lasso";
  drawWithTouch: boolean;
  pen: Brush;
  highlighter: Brush;
}>;

export type ToolAction =
  | { type: "tool/select"; tool: Tool }
  | { type: "tool/shape"; shape: Tools["shape"] }
  | { type: "tool/touch"; enabled: boolean }
  | { type: "tool/colour"; colour: string }
  | { type: "tool/width"; width: number };

export const initialTools: Tools = {
  selected: "pan",
  shape: "rectangle",
  drawWithTouch: false,
  pen: { tool: "pen", colour: "#232333", width: 2, opacity: 1 },
  highlighter: { tool: "highlighter", colour: "#ffda00", width: 12, opacity: 0.3 },
};

export function currentBrush(tools: Tools): Brush | null {
  const tool = tools.selected;
  return tool === "pen" || tool === "highlighter" ? tools[tool] : null;
}

export function changeTools(tools: Tools, action: ToolAction): Tools {
  const brush = currentBrush(tools);
  switch (action.type) {
    case "tool/shape":
      return action.shape === tools.shape ? tools : { ...tools, shape: action.shape };
    case "tool/select":
      return action.tool === tools.selected ? tools : { ...tools, selected: action.tool };
    case "tool/touch":
      return action.enabled === tools.drawWithTouch
        ? tools
        : { ...tools, drawWithTouch: action.enabled };
    case "tool/colour":
      if (!brush || brush.colour === action.colour) return tools;
      return { ...tools, [brush.tool]: { ...brush, colour: action.colour } };
    case "tool/width":
      if (
        !brush ||
        brush.width === action.width ||
        action.width <= 0 ||
        !Number.isFinite(action.width)
      )
        return tools;
      return { ...tools, [brush.tool]: { ...brush, width: action.width } };
  }
}
