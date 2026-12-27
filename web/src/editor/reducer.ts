import type { Audience } from "../repository/protocol";
import { selectedRevision, type DocumentRevision } from "../model/background";
import type { Point, Size } from "../model/geometry";
import { createStroke, type Brush, type StrokePoints } from "../model/ink";
import {
  addLayer,
  appendRevision,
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
  findDocument,
  fit,
  hasArea,
  pan,
  reset,
  resize,
  zoom,
  type Viewport,
  type ZoomDirection,
} from "../model/viewport";
import {
  recordEdit,
  replayHistory,
  selectionAfterRemoval,
  type HistoryAction,
  type PageHistory,
} from "./history";
import { displayedPage, editTarget, missingAnchors } from "./selectors";
import {
  selectionTransition,
  type Selection,
  type SelectionAction,
  type SelectionGesture,
} from "./selection";
import { textTransition, type TextSession, type TextAction } from "./text";
import {
  changeTools,
  currentBrush,
  initialTools,
  type Tool,
  type ToolAction,
  type Tools,
} from "./tools";

type ActiveEdit =
  | SelectionGesture
  | Readonly<{
      kind: "ink";
      id: string;
      layerId: string;
      touch: boolean;
      brush: Brush | null; // The eraser has no brush.
    }>;

export type EditorState = Readonly<{
  page: Page;
  revisionId: string | null;
  revisionVisit: number;
  selectedLayerId: string;
  view: Viewport;
  pendingFit: "notes" | "document" | null;
  tools: Tools;
  history: PageHistory;
  activeEdit: ActiveEdit | null;
  text: TextSession | null;
  selection: Selection | null;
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
  | HistoryAction
  | TextAction
  | SelectionAction
  | ToolAction
  | InkAction
  | { type: "view/revision"; id: string }
  | {
      type: "background/append";
      revision: DocumentRevision;
      expected: Page["background"];
      from: string;
    }
  | { type: "layer/add"; id: string; audience?: Audience }
  | { type: "view/pan"; displacement: Point; start?: Viewport }
  | { type: "view/zoom"; direction: ZoomDirection; anchor?: Point }
  | { type: "view/reset" }
  | { type: "view/document" }
  | { type: "view/locate"; layerId: string; itemId: string }
  | { type: "view/resize"; size: Size }
  | { type: "view/fit" };

export function initialiseEditor(page: Page): EditorState {
  const top = page.layers.at(-1);
  if (!top && !page.reader) throw new Error("A page needs at least one note layer");
  return {
    page,
    revisionId: selectedRevision(page.background)?.id ?? null,
    revisionVisit: 0,
    selectedLayerId: page.reader ? "" : top!.id,
    view: createViewport(),
    pendingFit: page.reader ? "document" : null,
    tools: initialTools,
    history: { undo: [], redo: [] },
    activeEdit: null,
    text: null,
    selection: null,
  };
}

function withPage(
  state: EditorState,
  page: Page,
  selectedLayerId = state.selectedLayerId,
): EditorState {
  return page === state.page ? state : { ...state, page, selectedLayerId };
}

function withView(
  state: EditorState,
  view: Viewport,
  pendingFit: EditorState["pendingFit"] = null,
): EditorState {
  if (view === state.view && pendingFit === state.pendingFit) return state;
  return { ...state, view, pendingFit };
}

function fitView(
  state: EditorState,
  view: Viewport,
  target: EditorState["pendingFit"],
): EditorState {
  if (!target || (target === "document" && !state.revisionId)) return withView(state, view);
  // Wait for layout without retaining stale bounds if the user changes visibility.
  if (!hasArea(view.size)) return withView(state, view, target);
  if (target === "document") {
    const revision = selectedRevision(state.page.background, state.revisionId);
    return withView(state, revision ? findDocument(view, revision.layout.bounds) : view);
  }
  return withView(state, fit(view, visibleBounds(displayedPage(state))));
}

export function reduceEditor(state: EditorState, action: EditorAction): EditorState {
  let next = recordEdit(state, transition(state, action), action);
  const targetId = editTarget(next)?.id;
  // Check after every action, even if a second action restores the target before release.
  if (next.activeEdit && (next.view !== state.view || targetId !== next.activeEdit.layerId)) {
    next = { ...next, activeEdit: null };
  }
  if (next.text && (targetId !== next.text.layerId || next.tools.selected !== state.tools.selected))
    next = { ...next, text: null };
  if (
    next.selection &&
    (next.selection.layerId !== targetId ||
      (next.tools.selected !== state.tools.selected && next.tools.selected !== "select"))
  )
    next = { ...next, selection: null };
  return next;
}

function transition(state: EditorState, action: EditorAction): EditorState {
  switch (action.type) {
    case "view/revision":
    case "background/append": {
      if (state.text || !state.revisionId) return state;
      let page = state.page;
      let revisionId: string;
      if (action.type === "background/append") {
        if (action.from !== state.revisionId || action.expected !== page.background) return state;
        page = appendRevision(page, action.revision);
        if (page === state.page) return state;
        revisionId = action.revision.id;
      } else {
        if (
          action.id === state.revisionId ||
          selectedRevision(page.background, action.id)?.id !== action.id
        )
          return state;
        revisionId = action.id;
      }
      return {
        ...state,
        page,
        revisionId,
        revisionVisit: state.revisionVisit + 1,
        activeEdit: null,
        selection: null,
        pendingFit: null,
      };
    }
    case "selection/start":
    case "selection/attach":
    case "selection/set":
    case "selection/cancel":
    case "selection/move":
    case "selection/resize":
    case "selection/delete":
      return selectionTransition(state, action);
    case "text/start":
    case "text/finish":
      return textTransition(state, action);
    case "history/replay":
      return replayHistory(state, action);
    case "tool/select":
    case "tool/shape":
    case "tool/touch":
    case "tool/colour":
    case "tool/width": {
      const tools = changeTools(state.tools, action);
      if (tools === state.tools) return state;
      const cancel =
        tools.selected !== state.tools.selected ||
        tools.shape !== state.tools.shape ||
        (state.activeEdit?.touch && !tools.drawWithTouch);
      return { ...state, tools, activeEdit: cancel ? null : state.activeEdit };
    }
    case "ink/start": {
      const { id, layerId, tool, touch } = action;
      if (
        state.activeEdit ||
        state.text ||
        (tool !== "pen" && tool !== "highlighter" && tool !== "eraser") ||
        tool !== state.tools.selected ||
        (touch && !state.tools.drawWithTouch) ||
        editTarget(state)?.id !== layerId
      )
        return state;
      return {
        ...state,
        activeEdit: { kind: "ink", id, layerId, touch, brush: currentBrush(state.tools) },
      };
    }
    case "ink/draw":
    case "ink/erase":
    case "ink/cancel": {
      const active = state.activeEdit;
      if (active?.kind !== "ink" || active.id !== action.id) return state;
      let page = state.page;
      if (editTarget(state)?.id === active.layerId) {
        if (action.type === "ink/draw" && active.brush) {
          const stroke = createStroke(
            state.page.reader ? active.layerId + "_" + active.id : active.id,
            active.brush,
            action.points,
          );
          page = appendStroke(page, active.layerId, stroke);
        } else if (action.type === "ink/erase" && !active.brush) {
          page = eraseStrokes(page, active.layerId, action.ids);
        }
      }
      return { ...state, page, activeEdit: null };
    }
    case "layer/add":
      return withPage(state, addLayer(state.page, action.id, action.audience), action.id);
    case "layer/select":
      if (action.id === state.selectedLayerId) return state;
      if (
        !state.page.layers.some(
          (layer) =>
            layer.id === action.id &&
            (!state.page.reader || layer.by?.author.id === state.page.reader.id),
        )
      )
        return state;
      return { ...state, selectedLayerId: action.id };
    case "layer/toggle":
      return withPage(state, toggleLayer(state.page, action.id));
    case "layer/lock":
      return withPage(state, setLayerLocked(state.page, action.id, action.locked));
    case "layer/rename":
      return withPage(state, renameLayer(state.page, action.id, action.name));
    case "layer/move":
      return withPage(state, moveLayer(state.page, action.id, action.placement));
    case "layer/deleteConfirmed":
      return withPage(
        state,
        removeLayer(state.page, action.id),
        selectionAfterRemoval(state, action.id),
      );
    case "view/pan":
      return withView(state, pan(state.view, action.displacement, action.start));
    case "view/zoom":
      return withView(state, zoom(state.view, action.direction, action.anchor));
    case "view/reset":
      return withView(state, reset(state.view));
    case "view/fit":
      return fitView(state, state.view, "notes");
    case "view/document":
      return fitView(state, state.view, "document");
    case "view/locate": {
      const match = missingAnchors(state).find(
        ({ layer, item }) => layer.id === action.layerId && item.id === action.itemId,
      );
      if (!match || !hasArea(state.view.size)) return state;
      const placed = fit(state.view, match.item.bounds);
      return withView(state, { ...placed, zoom: Math.min(state.view.zoom, placed.zoom) });
    }
    case "view/resize": {
      const view = resize(state.view, action.size);
      return fitView(state, view, state.pendingFit);
    }
  }
}
