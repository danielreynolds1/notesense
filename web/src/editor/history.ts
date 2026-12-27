import { itemChange, replayItems, type ItemChange } from "../model/itemChanges";
import {
  canEditLayer,
  canRemoveLayer,
  moveLayerTo,
  removeLayer,
  renameLayer,
  restoreLayer,
  updateLayer,
  type NoteLayer,
} from "../model/page";
import type { EditorAction, EditorState } from "./reducer";

export type Direction = "undo" | "redo";
export type HistoryEntry = Readonly<
  { pageId: string; layerId: string; label: string } & (
    | { kind: "content"; change: ItemChange }
    | { kind: "rename"; before: string; after: string }
    | { kind: "move"; before: number; after: number }
    | { kind: "add" | "delete"; layer: NoteLayer; index: number }
  )
>;
export type PageHistory = Readonly<Record<Direction, readonly HistoryEntry[]>>;
export type HistoryAction = {
  type: "history/replay";
  direction: Direction;
  confirmed?: HistoryEntry;
};

export function selectionAfterRemoval(state: EditorState, id: string) {
  if (state.selectedLayerId !== id) return state.selectedLayerId;
  if (state.page.reader) return "";
  const { layers } = state.page;
  const index = layers.findIndex((layer) => layer.id === id);
  return (layers[index - 1] ?? layers[index + 1])?.id ?? state.selectedLayerId;
}

const labels = {
  "ink/draw": "Draw stroke",
  "ink/erase": "Erase strokes",
  "selection/move": "Move selection",
  "selection/delete": "Delete selection",
  "selection/resize": "Resize text box",
  "selection/attach": "Change anchor",
};

function entryFor(
  before: EditorState,
  after: EditorState,
  action: EditorAction,
): HistoryEntry | undefined {
  if (before.page.reader && action.type === "layer/move") return;
  const pageId = before.page.id;
  const previous = before.page.layers;
  const current = after.page.layers;
  switch (action.type) {
    case "ink/draw":
    case "selection/move":
    case "selection/attach":
    case "selection/delete":
    case "selection/resize":
    case "text/finish":
    case "ink/erase": {
      const layerId = before.selectedLayerId;
      const oldLayer = previous.find((layer) => layer.id === layerId);
      const newLayer = current.find((layer) => layer.id === layerId);
      if (!oldLayer || !newLayer || oldLayer.items === newLayer.items) return;
      const label =
        action.type !== "text/finish"
          ? labels[action.type]
          : !action.box
            ? "Delete text"
            : before.text?.original
              ? "Edit text"
              : "Add text";
      return {
        kind: "content",
        pageId,
        layerId,
        label,
        change: itemChange(oldLayer.items, newLayer.items),
      };
    }
    case "layer/rename": {
      const oldLayer = previous.find((layer) => layer.id === action.id);
      const newLayer = current.find((layer) => layer.id === action.id);
      if (!oldLayer || !newLayer) return;
      return {
        kind: "rename",
        pageId,
        layerId: action.id,
        label: "Rename layer",
        before: oldLayer.name,
        after: newLayer.name,
      };
    }
    case "layer/move":
      return {
        kind: "move",
        pageId,
        layerId: action.id,
        label: "Move layer",
        before: previous.findIndex((layer) => layer.id === action.id),
        after: current.findIndex((layer) => layer.id === action.id),
      };
    case "layer/add":
    case "layer/deleteConfirmed": {
      const adding = action.type === "layer/add";
      const layers = adding ? current : previous;
      const index = layers.findIndex((layer) => layer.id === action.id);
      const layer = layers[index];
      if (!layer) return;
      return {
        kind: adding ? "add" : "delete",
        pageId,
        layerId: action.id,
        label: adding ? "Add layer" : "Delete layer",
        layer,
        index,
      };
    }
    default:
      return undefined;
  }
}

export function recordEdit(
  before: EditorState,
  after: EditorState,
  action: EditorAction,
): EditorState {
  if (before.page === after.page) return after;
  const entry = entryFor(before, after, action);
  if (!entry) return after;
  return { ...after, history: { undo: [...before.history.undo, entry], redo: [] } };
}

// Inspect just the next entry. A protected target must never skip a step.
export function historyStep({ page, history }: EditorState, direction: Direction) {
  const entry = history[direction].at(-1);
  if (!entry) return;
  const layer = page.layers.find((candidate) => candidate.id === entry.layerId);
  const removes = entry.kind === (direction === "undo" ? "add" : "delete");
  const restores = entry.kind === (direction === "undo" ? "delete" : "add");
  const operation = direction + " " + entry.label;
  let blocked: string | undefined;
  if (page.id !== entry.pageId || (restores ? layer : !layer)) {
    blocked = "Cannot " + operation + " because the target has changed.";
  } else if (
    page.reader &&
    (layer ? layer.by?.author.id : "layer" in entry ? entry.layer.by?.author.id : undefined) !==
      page.reader.id
  ) {
    blocked = "Only the original author can replay this change.";
  } else if (layer && (page.reader || entry.kind === "content") && !canEditLayer(layer)) {
    const remedy = layer.visible ? "Unlock" : layer.locked ? "Show and unlock" : "Show";
    blocked = remedy + " " + layer.name + " to " + operation + ".";
  } else if (layer && removes && !canRemoveLayer(page, layer)) {
    blocked = layer.locked
      ? "Unlock " + layer.name + " to " + operation + "."
      : "Keep at least one layer. Cannot " + operation + ".";
  }
  if (page.reader && layer && !blocked) {
    const undo = direction === "undo";
    const stale =
      entry.kind === "content"
        ? (undo
            ? replayItems(layer.items, entry.change.after, entry.change.before)
            : replayItems(layer.items, entry.change.before, entry.change.after)) === layer.items
        : entry.kind === "rename"
          ? layer.name !== (undo ? entry.after : entry.before)
          : "layer" in entry &&
            (layer.name !== entry.layer.name ||
              layer.items.length !== entry.layer.items.length ||
              layer.items.some((item, i) => item !== entry.layer.items[i]));
    if (stale) blocked = "Cannot " + operation + " because another edit changed the target.";
  }
  return { entry, layer, removes, blocked };
}

export function replayHistory(
  state: EditorState,
  { direction, confirmed }: HistoryAction,
): EditorState {
  const step = historyStep(state, direction);
  if (!step || step.blocked || state.activeEdit || state.text) return state;
  const { entry, layer, removes } = step;
  if (removes ? confirmed !== entry : confirmed !== undefined) return state;
  const undo = direction === "undo";
  let { page, selectedLayerId } = state;
  let transfer = entry;
  switch (entry.kind) {
    case "content": {
      const { before, after } = entry.change;
      page = updateLayer(page, entry.layerId, (current) => {
        const items = undo
          ? replayItems(current.items, after, before)
          : replayItems(current.items, before, after);
        return items === current.items ? current : { ...current, items };
      });
      if (!page.reader) selectedLayerId = entry.layerId;
      break;
    }
    case "rename":
      if (layer?.name !== (undo ? entry.after : entry.before)) return state;
      page = renameLayer(page, entry.layerId, undo ? entry.before : entry.after);
      break;
    case "move":
      if (page.layers[undo ? entry.after : entry.before]?.id !== entry.layerId) return state;
      page = moveLayerTo(page, entry.layerId, undo ? entry.before : entry.after);
      break;
    case "add":
    case "delete":
      if (removes) {
        if (
          !layer ||
          layer.name !== entry.layer.name ||
          (!page.reader && page.layers[entry.index] !== layer)
        )
          return state;
        page = removeLayer(page, entry.layerId);
        selectedLayerId = selectionAfterRemoval(state, entry.layerId);
        // Visibility can change between a restoration and the next removal.
        transfer = { ...entry, layer };
      } else {
        page = restoreLayer(
          page,
          entry.layer,
          page.reader ? Math.min(entry.index, page.layers.length) : entry.index,
        );
        if (!page.reader && entry.kind === "add") selectedLayerId = entry.layerId;
      }
      break;
  }
  if (page === state.page) return state;
  const opposite = undo ? "redo" : "undo";
  const history = {
    ...state.history,
    [direction]: state.history[direction].slice(0, -1),
    [opposite]: [...state.history[opposite], transfer],
  };
  return {
    ...state,
    page,
    selectedLayerId,
    history,
    selection: entry.kind === "content" ? null : state.selection,
  };
}
