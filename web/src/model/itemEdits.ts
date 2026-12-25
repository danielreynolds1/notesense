import type { Point } from "./geometry";
import { canEditLayer, updateLayer, type NoteItem, type Page } from "./page";
import { minimumTextWidth, type TextBox } from "./text";

export function translateItem(item: NoteItem, delta: Point): NoteItem {
  const { x, y } = delta;
  const { left, top, right, bottom } = item.bounds;
  const bounds = { left: left + x, top: top + y, right: right + x, bottom: bottom + y };
  if (item.kind === "text") return { ...item, bounds };
  const move = (p: Point) => ({ x: p.x + x, y: p.y + y });
  const [first, ...rest] = item.points;
  return { ...item, bounds, points: [move(first), ...rest.map(move)] };
}

function editSet(
  page: Page,
  layerId: string,
  ids: ReadonlySet<string>,
  edit: (item: NoteItem) => NoteItem | null,
): Page {
  if (!ids.size) return page;
  return updateLayer(page, layerId, (layer) => {
    if (!canEditLayer(layer)) return layer;
    let matched = 0;
    const items: NoteItem[] = [];
    for (const item of layer.items) {
      if (!ids.has(item.id)) {
        items.push(item);
        continue;
      }
      matched++;
      const result = edit(item);
      if (result) {
        if (result === item || !Object.values(result.bounds).every(Number.isFinite)) return layer;
        items.push(result);
      }
    }
    // Discard all proposed changes if even one ID is stale.
    return matched === ids.size ? { ...layer, items } : layer;
  });
}

export function moveItems(
  page: Page,
  layerId: string,
  ids: ReadonlySet<string>,
  delta: Point,
): Page {
  if ((delta.x === 0 && delta.y === 0) || !Number.isFinite(delta.x) || !Number.isFinite(delta.y))
    return page;
  return editSet(page, layerId, ids, (item) => translateItem(item, delta));
}

export function deleteItems(page: Page, layerId: string, ids: ReadonlySet<string>): Page {
  return editSet(page, layerId, ids, () => null);
}

export function resizeItem(page: Page, layerId: string, box: TextBox): Page {
  const { left, top, right, bottom } = box.bounds;
  if (right - left < minimumTextWidth || bottom <= top) return page;
  return editSet(page, layerId, new Set([box.id]), (item) => {
    if (
      item.kind !== "text" ||
      box.doc !== item.doc ||
      item.bounds.left !== left ||
      item.bounds.top !== top ||
      item.bounds.right === right
    )
      return item;
    return box;
  });
}
