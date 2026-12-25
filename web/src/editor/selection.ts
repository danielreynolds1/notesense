import type { Point } from "../model/geometry";
import { attachItems, moveItems, deleteItems, resizeItem } from "../model/itemEdits";
import type { NoteLayer } from "../model/page";
import type { TextBox } from "../model/text";
import type { EditorState } from "./reducer";
import { editTarget } from "./selectors";

export type Selection = Readonly<{ layerId: string; ids: ReadonlySet<string> }>;
export type SelectionGesture = Readonly<{
  kind: "select" | "move" | "resize";
  id: string;
  layerId: string;
  touch?: never;
  brush?: never;
}>;
export type SelectionAction =
  | { type: "selection/attach"; selection: Selection; revisionId: string; key: string | null }
  | { type: "selection/start"; id: string; layerId: string; operation: SelectionGesture["kind"] }
  | { type: "selection/move"; id: string; delta: Point; tap?: string }
  | { type: "selection/resize"; id: string; box: TextBox }
  | { type: "selection/delete" }
  | { type: "selection/set"; id: string; ids: ReadonlySet<string> }
  | { type: "selection/cancel"; id: string };

export function selectedItems(layer: NoteLayer | undefined, selection: Selection | null) {
  if (!layer || layer.id !== selection?.layerId) return [];
  const items = layer.items.filter((item) => selection.ids.has(item.id));
  return items.length === selection.ids.size ? items : [];
}

export function selectionTransition(state: EditorState, action: SelectionAction): EditorState {
  const layer = editTarget(state);
  const { selection } = state;
  if (action.type === "selection/attach") {
    if (
      selection !== action.selection ||
      state.activeEdit ||
      state.text ||
      layer?.id !== selection.layerId ||
      state.revisionId !== action.revisionId
    )
      return state;
    const page = attachItems(state.page, layer.id, selection.ids, action.revisionId, action.key);
    return page === state.page ? state : { ...state, page };
  }
  if (action.type === "selection/delete") {
    if (!selection || state.activeEdit || state.text || layer?.id !== selection.layerId)
      return state;
    const page = deleteItems(state.page, layer.id, selection.ids);
    return page === state.page ? state : { ...state, page, selection: null };
  }
  if (action.type === "selection/start") {
    if (state.text || state.activeEdit || layer?.id !== action.layerId) return state;
    const kind = action.operation;
    if (kind === "select") {
      if (state.tools.selected !== "select") return state;
    } else {
      const items = selectedItems(layer, selection);
      if (!items.length || (kind === "resize" && (items.length !== 1 || items[0]?.kind !== "text")))
        return state;
    }
    return { ...state, activeEdit: { kind, id: action.id, layerId: layer.id } };
  }
  const active = state.activeEdit;
  if (!active || active.kind === "ink" || active.id !== action.id) return state;
  const next = { ...state, activeEdit: null };
  if (action.type === "selection/cancel" || layer?.id !== active.layerId) return next;
  if (action.type === "selection/move") {
    if (active.kind !== "move" || !selection) return state;
    if (action.tap && selection.ids.has(action.tap) && !action.delta.x && !action.delta.y) {
      return { ...next, selection: { layerId: layer.id, ids: new Set([action.tap]) } };
    }
    return {
      ...next,
      page: moveItems(state.page, layer.id, selection.ids, action.delta, state.revisionId),
    };
  }
  if (action.type === "selection/resize") {
    if (active.kind !== "resize" || selection?.ids.size !== 1 || !selection.ids.has(action.box.id))
      return state;
    return { ...next, page: resizeItem(state.page, layer.id, action.box, state.revisionId) };
  }
  if (active.kind !== "select") return state;
  if (!action.ids.size) return { ...next, selection: null };
  const picked = { layerId: layer.id, ids: action.ids };
  return selectedItems(layer, picked).length ? { ...next, selection: picked } : next;
}
