import type { Bounds } from "../../src/model/geometry";
import { createStroke } from "../../src/model/ink";

// Keep the exact rectangles used by the projection and layer-order tests.
export function strokeIn(id: string, { left, top, right, bottom }: Bounds) {
  const width = Math.min(right - left, bottom - top);
  const radius = width / 2;
  const start = { x: left + radius, y: top + radius };
  const end = { x: right - radius, y: bottom - radius };
  return createStroke(
    id,
    { tool: "pen", colour: id === "upper" ? "red" : "blue", width, opacity: 1 },
    start.x === end.x && start.y === end.y ? [start] : [start, end],
  );
}
