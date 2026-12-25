import type { Point } from "../model/geometry";
import { updateLayer } from "../model/page";
import { textAt } from "../model/selection";
import { initialTextWidth, type TextBox } from "../model/text";
import type { EditorState } from "./reducer";
import { editTarget } from "./selectors";

export type TextSession = Readonly<{
  id: string;
  layerId: string;
  itemId: string;
  original: TextBox | null;
  position: Point;
  width: number;
  at?: Point;
}>;

export type TextAction =
  | ({ type: "text/start"; id: string; layerId: string } & ({ at: Point } | { itemId: string }))
  | { type: "text/finish"; id: string; box: TextBox | null };

export function textTransition(state: EditorState, action: TextAction): EditorState {
  const target = editTarget(state);
  if (!target || state.activeEdit) return state;
  if (action.type === "text/start") {
    if (state.text || action.layerId !== target.id) return state;
    const pointer = "at" in action;
    if (pointer && state.tools.selected !== "text") return state;
    const item = pointer
      ? textAt(target, action.at)
      : target.items.find((item) => item.id === action.itemId);
    if (item && item.kind !== "text") return state;
    if (!pointer && (!item || state.selection?.ids.size !== 1 || !state.selection.ids.has(item.id)))
      return state;
    const position = item
      ? { x: item.bounds.left, y: item.bounds.top }
      : pointer
        ? action.at
        : null;
    if (!position || !Number.isFinite(position.x) || !Number.isFinite(position.y)) return state;
    const text: TextSession = {
      id: action.id,
      layerId: target.id,
      itemId: item?.id ?? action.id,
      original: item ?? null,
      position,
      width: item ? item.bounds.right - item.bounds.left : initialTextWidth,
      ...(pointer && item && { at: action.at }),
    };
    return { ...state, selection: null, text };
  }

  const { text } = state;
  if (!text || text.id !== action.id || text.layerId !== target.id) return state;
  const { original, itemId } = text;
  const { box } = action;
  if (box && box.id !== itemId) return state;
  const index = target.items.findIndex((item) => item.id === itemId);
  if ((target.items[index] ?? null) !== original) return state;
  let page = state.page;
  if (box !== original) {
    const items = !box
      ? target.items.toSpliced(index, 1)
      : original
        ? target.items.with(index, box)
        : [...target.items, box];
    page = updateLayer(page, target.id, (layer) => ({ ...layer, items }));
  }
  return {
    ...state,
    page,
    text: null,
    selection: box ? { layerId: target.id, ids: new Set([itemId]) } : null,
  };
}
