import { frame, regions, translateItem, type Frame } from "./placement";
import type { Point } from "./geometry";
import { canEditLayer, updateLayer, type NoteItem, type Page } from "./page";
import { minimumTextWidth, type TextBox } from "./text";

function editSet(
  page: Page,
  layerId: string,
  ids: ReadonlySet<string>,
  edit: (item: NoteItem) => NoteItem | null | undefined,
): Page {
  if (!ids.size) return page;
  return updateLayer(page, layerId, (layer) => {
    if (!canEditLayer(layer)) return layer;
    let matched = 0;
    let changed = false;
    const items: NoteItem[] = [];
    for (const item of layer.items) {
      if (!ids.has(item.id)) {
        items.push(item);
        continue;
      }
      matched++;
      const result = edit(item);
      if (result === undefined) return layer;
      if (result !== item) changed = true;
      if (result) {
        if (!validBounds(result)) return layer;
        items.push(result);
      }
    }
    // Discard all proposed changes if even one ID is stale.
    return changed && matched === ids.size ? { ...layer, items } : layer;
  });
}

function validBounds({ bounds }: NoteItem) {
  return (
    Object.values(bounds).every(Number.isFinite) &&
    bounds.right > bounds.left &&
    bounds.bottom > bounds.top
  );
}

export function attachItems(
  page: Page,
  layerId: string,
  ids: ReadonlySet<string>,
  revisionId: string,
  key: string | null,
) {
  const view = frame(page.background, revisionId);
  if (
    !view ||
    view.revision.id !== revisionId ||
    (key !== null && !regions(view.revision).has(key))
  )
    return page;
  return editSet(page, layerId, ids, (item) => {
    if ((item.binding?.key ?? null) === key) return item;
    const { item: displayed } = view.resolve(item);
    const { binding: _binding, ...geometry } = displayed;
    return key === null ? geometry : { ...geometry, binding: { key, reference: revisionId } };
  });
}

// A placement edit moves the saved frame to the one used for display, even
// when it is a fallback. Unchanged text sessions retain the exact saved item.
export function editBox(original: TextBox, box: TextBox, view?: Frame): TextBox {
  if (box === original || box.id !== original.id || !validBounds(box)) return original;
  const current = view?.resolve(original);
  const bounds = (current?.item ?? original).bounds;
  if (bounds.left !== box.bounds.left || bounds.top !== box.bounds.top) return original;
  if (
    box.doc === original.doc &&
    bounds.right === box.bounds.right &&
    bounds.bottom === box.bounds.bottom
  )
    return original;
  return current?.binding ? { ...box, binding: current.binding } : box;
}

export function moveItems(
  page: Page,
  layerId: string,
  ids: ReadonlySet<string>,
  delta: Point,
  revisionId?: string | null,
): Page {
  if ((delta.x === 0 && delta.y === 0) || !Number.isFinite(delta.x) || !Number.isFinite(delta.y))
    return page;
  const view = frame(page.background, revisionId);
  if (revisionId && view?.revision.id !== revisionId) return page;
  return editSet(page, layerId, ids, (item) => {
    const current = view?.resolve(item);
    const moved = translateItem(current?.item ?? item, delta);
    return current?.binding ? { ...moved, binding: current.binding } : moved;
  });
}

export function deleteItems(page: Page, layerId: string, ids: ReadonlySet<string>): Page {
  return editSet(page, layerId, ids, () => null);
}

export function resizeItem(
  page: Page,
  layerId: string,
  box: TextBox,
  revisionId?: string | null,
): Page {
  const { left, top, right, bottom } = box.bounds;
  if (right - left < minimumTextWidth || bottom <= top) return page;
  const view = frame(page.background, revisionId);
  if (revisionId && view?.revision.id !== revisionId) return page;
  return editSet(page, layerId, new Set([box.id]), (item) => {
    if (
      item.kind !== "text" ||
      box.doc !== item.doc ||
      (view?.resolve(item).item ?? item).bounds.right === right
    )
      return item;
    return editBox(item, box, view);
  });
}
