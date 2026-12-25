import type { Point, Size } from "../model/geometry";
import {
  appendLayer,
  moveLayer,
  removeLayer,
  renameLayer,
  setLayerLocked,
  toggleLayer,
  visibleBounds,
  type LayerPlacement,
  type Page,
} from "../model/page";
import {
  createViewport,
  fit,
  hasArea,
  pan,
  reset,
  resize,
  zoom,
  type Viewport,
  type ZoomDirection,
} from "../model/viewport";

export type EditorState = Readonly<{
  page: Page;
  selectedLayerId: string;
  view: Viewport;
  fitPending: boolean;
}>;

export type LayerAction =
  | { type: "layer/deleteConfirmed"; id: string }
  | { type: "layer/select"; id: string }
  | { type: "layer/rename"; id: string; name: string }
  | { type: "layer/move"; id: string; placement: LayerPlacement }
  | { type: "layer/toggle"; id: string }
  | { type: "layer/lock"; id: string; locked: boolean };

export type EditorAction =
  | LayerAction
  | { type: "layer/add"; id: string }
  | { type: "view/pan"; displacement: Point; start?: Viewport }
  | { type: "view/zoom"; direction: ZoomDirection; anchor?: Point }
  | { type: "view/reset" }
  | { type: "view/resize"; size: Size }
  | { type: "view/fit" };

export function initialiseEditor(page: Page): EditorState {
  const top = page.layers.at(-1);
  if (!top) throw new Error("A page needs at least one note layer");
  return { page, selectedLayerId: top.id, view: createViewport(), fitPending: false };
}

function withPage(
  state: EditorState,
  page: Page,
  selectedLayerId = state.selectedLayerId,
): EditorState {
  return page === state.page ? state : { ...state, page, selectedLayerId };
}

function withView(state: EditorState, view: Viewport, fitPending = false): EditorState {
  if (view === state.view && fitPending === state.fitPending) return state;
  return { ...state, view, fitPending };
}

function fitVisible(state: EditorState, view: Viewport): EditorState {
  // Wait for layout without retaining stale bounds if the user changes visibility.
  if (!hasArea(view.size)) return withView(state, view, true);
  return withView(state, fit(view, visibleBounds(state.page)));
}

export function reduceEditor(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "layer/add":
      return withPage(state, appendLayer(state.page, action.id), action.id);
    case "layer/select":
      if (action.id === state.selectedLayerId) return state;
      if (!state.page.layers.some((layer) => layer.id === action.id)) return state;
      return { ...state, selectedLayerId: action.id };
    case "layer/toggle":
      return withPage(state, toggleLayer(state.page, action.id));
    case "layer/lock":
      return withPage(state, setLayerLocked(state.page, action.id, action.locked));
    case "layer/rename":
      return withPage(state, renameLayer(state.page, action.id, action.name));
    case "layer/move":
      return withPage(state, moveLayer(state.page, action.id, action.placement));
    case "layer/deleteConfirmed": {
      const page = removeLayer(state.page, action.id);
      if (page === state.page || action.id !== state.selectedLayerId) return withPage(state, page);
      // In paint order the row just below the selection is its predecessor.
      const { layers } = state.page;
      const index = layers.findIndex((layer) => layer.id === action.id);
      const next = layers[index - 1] ?? layers[index + 1];
      return next ? withPage(state, page, next.id) : state;
    }
    case "view/pan":
      return withView(state, pan(state.view, action.displacement, action.start));
    case "view/zoom":
      return withView(state, zoom(state.view, action.direction, action.anchor));
    case "view/reset":
      return withView(state, reset(state.view));
    case "view/fit":
      return fitVisible(state, state.view);
    case "view/resize": {
      const view = resize(state.view, action.size);
      return state.fitPending ? fitVisible(state, view) : withView(state, view);
    }
  }
}
