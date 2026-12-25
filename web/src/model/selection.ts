import type { Bounds, Point } from "./geometry";
import type { NoteLayer } from "./page";
import type { TextBox } from "./text";

export function containsPoint(box: Bounds, { x, y }: Point) {
  return x >= box.left && x <= box.right && y >= box.top && y <= box.bottom;
}

export function textAt(layer: NoteLayer, point: Point) {
  return layer.items.findLast(
    (item): item is TextBox => item.kind === "text" && containsPoint(item.bounds, point),
  );
}
