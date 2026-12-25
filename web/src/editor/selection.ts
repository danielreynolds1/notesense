import type { NoteLayer } from "../model/page";
import type { EditorState } from "./reducer";
import { editTarget } from "./selectors";

export type Selection = Readonly<{ layerId: string; ids: ReadonlySet<string> }>;
export type SelectionGesture = Readonly<{
  kind: "select";
  id: string;
  layerId: string;
  touch?: never;
  brush?: never;
}>;
export type SelectionAction =
  | { type: "selection/start"; id: string; layerId: string }
  | { type: "selection/set"; id: string; ids: ReadonlySet<string> }
  | { type: "selection/cancel"; id: string };

export function selectedItems(layer: NoteLayer | undefined, selection: Selection | null) {
  if (!layer || layer.id !== selection?.layerId) return [];
  const items = layer.items.filter((item) => selection.ids.has(item.id));
  return items.length === selection.ids.size ? items : [];
}

export function selectionTransition(state: EditorState, action: SelectionAction): EditorState {
  const layer = editTarget(state);
  if (action.type === "selection/start") {
    if (
      state.text ||
      state.activeEdit ||
      state.tools.selected !== "select" ||
      layer?.id !== action.layerId
    )
      return state;
    return { ...state, activeEdit: { kind: "select", id: action.id, layerId: layer.id } };
  }
  const active = state.activeEdit;
  if (active?.kind !== "select" || active.id !== action.id) return state;
  const next = { ...state, activeEdit: null };
  if (action.type === "selection/cancel" || layer?.id !== active.layerId) return next;
  if (!action.ids.size) return { ...next, selection: null };
  const selection = { layerId: layer.id, ids: action.ids };
  return selectedItems(layer, selection).length ? { ...next, selection } : next;
}
