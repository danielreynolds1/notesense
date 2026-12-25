import type { NoteItem } from "./page";

type ItemSlot = Readonly<{ index: number; item: NoteItem }>;
type Side = Readonly<{ length: number; slots: readonly ItemSlot[] }>;
export type ItemChange = Readonly<{ before: Side; after: Side }>;

// Item operations preserve the relative order and identity of untouched items.
// Retain only the changed slots, even for a sweep across a large layer.
function changedSlots(items: readonly NoteItem[], other: readonly NoteItem[]): Side {
  const unchanged = new Set(other);
  const slots: ItemSlot[] = [];
  items.forEach((item, index) => {
    if (!unchanged.has(item)) slots.push({ index, item });
  });
  return { length: items.length, slots };
}

export function itemChange(before: readonly NoteItem[], after: readonly NoteItem[]): ItemChange {
  return { before: changedSlots(before, after), after: changedSlots(after, before) };
}

export function replayItems(
  items: readonly NoteItem[],
  source: Side,
  target: Side,
): readonly NoteItem[] {
  if (
    items.length !== source.length ||
    source.slots.some(({ index, item }) => items[index] !== item)
  )
    return items;

  const removed = new Set(source.slots.map((slot) => slot.item));
  const incoming = new Set(target.slots.map((slot) => slot.item.id));
  const remaining = items.filter((item) => !removed.has(item));
  if (remaining.some((item) => incoming.has(item.id))) return items;
  // Merge sorted slots in one pass, including nonadjacent erasures.
  const result: NoteItem[] = [];
  let nextSlot = 0;
  let nextItem = 0;
  for (let index = 0; index < target.length; index++) {
    const slot = target.slots[nextSlot];
    if (slot?.index === index) {
      result.push(slot.item);
      nextSlot++;
    } else {
      const item = remaining[nextItem++];
      if (!item) return items;
      result.push(item);
    }
  }
  return result;
}
