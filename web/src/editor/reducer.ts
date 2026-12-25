import type { Point, Size } from "../model/geometry";
import { createStroke, type Brush, type StrokePoints } from "../model/ink";
import {
  appendLayer,
  appendStroke,
  eraseStrokes,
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
import { editTarget } from "./selectors";
import {
  changeTools,
  currentBrush,
  initialTools,
  type Tool,
  type ToolAction,
  type Tools,
} from "./tools";

type ActiveEdit = Readonly<{
  id: string;
  layerId: string;
  touch: boolean;
  brush: Brush | null; // The eraser has no brush.
}>;

export type EditorState = Readonly<{
  page: Page;
  selectedLayerId: string;
  view: Viewport;
  fitPending: boolean;
  tools: Tools;
  activeEdit: ActiveEdit | null;
}>;

export type LayerAction =
  | { type: "layer/deleteConfirmed"; id: string }
  | { type: "layer/select"; id: string }
  | { type: "layer/rename"; id: string; name: string }
  | { type: "layer/move"; id: string; placement: LayerPlacement }
  | { type: "layer/toggle"; id: string }
  | { type: "layer/lock"; id: string; locked: boolean };

export type InkAction =
  | { type: "ink/start"; id: string; layerId: string; tool: Tool; touch: boolean }
  | { type: "ink/draw"; id: string; points: StrokePoints }
  | { type: "ink/erase"; id: string; ids: ReadonlySet<string> }
  | { type: "ink/cancel"; id: string };

export type EditorAction =
  | LayerAction
  | ToolAction
  | InkAction
  | { type: "layer/add"; id: string }
  | { type: "view/pan"; displacement: Point; start?: Viewport }
  | { type: "view/zoom"; direction: ZoomDirection; anchor?: Point }
  | { type: "view/reset" }
  | { type: "view/resize"; size: Size }
  | { type: "view/fit" };

export function initialiseEditor(page: Page): EditorState {
  const top = page.layers.at(-1);
  if (!top) throw new Error("A page needs at least one note layer");
  return {
    page,
    selectedLayerId: top.id,
    view: createViewport(),
    fitPending: false,
    tools: initialTools,
    activeEdit: null,
  };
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
  const next = transition(state, action);
  // Check after every action, even if a second action restores the target before release.
  if (
    next.activeEdit &&
    (next.view !== state.view || editTarget(next)?.id !== next.activeEdit.layerId)
  ) {
    return { ...next, activeEdit: null };
  }
  return next;
}

function transition(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "tool/select":
    case "tool/touch":
    case "tool/colour":
    case "tool/width": {
      const tools = changeTools(state.tools, action);
      if (tools === state.tools) return state;
      const cancel =
        tools.selected !== state.tools.selected ||
        (state.activeEdit?.touch && !tools.drawWithTouch);
      return { ...state, tools, activeEdit: cancel ? null : state.activeEdit };
    }
    case "ink/start": {
      const { id, layerId, tool, touch } = action;
      if (
        state.activeEdit ||
        tool === "pan" ||
        tool !== state.tools.selected ||
        (touch && !state.tools.drawWithTouch) ||
        editTarget(state)?.id !== layerId
      )
        return state;
      return { ...state, activeEdit: { id, layerId, touch, brush: currentBrush(state.tools) } };
    }
    case "ink/draw":
    case "ink/erase":
    case "ink/cancel": {
      const active = state.activeEdit;
      if (!active || active.id !== action.id) return state;
      let page = state.page;
      if (editTarget(state)?.id === active.layerId) {
        if (action.type === "ink/draw" && active.brush) {
          const stroke = createStroke(active.id, active.brush, action.points);
          page = appendStroke(page, active.layerId, stroke);
        } else if (action.type === "ink/erase" && !active.brush) {
          page = eraseStrokes(page, active.layerId, action.ids);
        }
      }
      return { ...state, page, activeEdit: null };
    }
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
