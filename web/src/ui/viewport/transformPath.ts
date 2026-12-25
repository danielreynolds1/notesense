import type { SelectionAction } from "../../editor/selection";
import type { Point } from "../../model/geometry";
import type { TextBox } from "../../model/text";
import { resizeText } from "../text/layout";

export type TransformEdit = Extract<
  SelectionAction,
  { type: "selection/move" | "selection/resize" }
>;

// Every preview and the release use the total displacement from the press.
// Measuring just the final width of a frame avoids layout work for intermediate samples.
export function transformPath(start: Point, zoom: number, box: TextBox | null, tap?: string) {
  let end = start;
  let moved = false;
  let measured = box;
  return {
    add(local: Point) {
      end = local;
      if (end.x !== start.x || end.y !== start.y) moved = true;
    },
    snapshot(id: string): TransformEdit {
      const x = (end.x - start.x) / zoom;
      if (box) {
        const width = box.bounds.right - box.bounds.left + x;
        measured = resizeText(box, width, measured);
        return { type: "selection/resize", id, box: measured };
      }
      const delta = { x, y: (end.y - start.y) / zoom };
      return { type: "selection/move", id, delta, ...(!moved && tap && { tap }) };
    },
  };
}
