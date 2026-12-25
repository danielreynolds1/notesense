import type { EditorState } from "../editor/reducer";
import type { ViewPreference } from "../storage/preferences";

export function rememberView({ selectedLayerId, view }: EditorState): ViewPreference {
  return { selectedLayerId, centre: view.centre, zoom: view.zoom };
}

export function withPreference(state: EditorState, value: unknown): EditorState {
  if (!value || typeof value !== "object") return state;
  const { selectedLayerId, centre, zoom } = value as Partial<ViewPreference>;
  const selected =
    selectedLayerId && state.page.layers.some((layer) => layer.id === selectedLayerId);
  const valid =
    centre &&
    Number.isFinite(centre.x) &&
    Number.isFinite(centre.y) &&
    typeof zoom === "number" &&
    Number.isFinite(zoom) &&
    zoom > 0;
  return {
    ...state,
    selectedLayerId: selected ? selectedLayerId : state.selectedLayerId,
    view: valid ? { ...state.view, centre: { x: centre.x, y: centre.y }, zoom } : state.view,
  };
}
