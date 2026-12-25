import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState, type Dispatch } from "react";
import { historyStep, type Direction, type HistoryEntry } from "../editor/history";
import type { EditorAction, EditorState } from "../editor/reducer";
import { canRemoveLayer } from "../model/page";

type Removal = {
  id: string;
  name: string;
  origin: HTMLElement | null;
  history?: { direction: Direction; entry: HistoryEntry };
};

export function historyShortcut(event: KeyboardEvent): Direction | undefined {
  if (
    event.defaultPrevented ||
    event.isComposing ||
    event.altKey ||
    !(event.metaKey || event.ctrlKey)
  )
    return;
  const key = event.key.toLowerCase();
  if (key === "z") return event.shiftKey ? "redo" : "undo";
  if (key === "y" && event.ctrlKey && !event.shiftKey) return "redo";
  return;
}

export function usePageHistory(state: EditorState, dispatch: Dispatch<EditorAction>) {
  const root = useRef<HTMLElement>(null);
  const [removal, setRemoval] = useState<Removal | null>(null);
  const [inspected, inspect] = useState<Direction | null>(null);
  const returnFocus = useRef<HTMLElement | "selection" | null>(null);
  const steps = { undo: historyStep(state, "undo"), redo: historyStep(state, "redo") };

  function requestDelete(id: string, name: string) {
    const origin =
      root.current?.querySelector<HTMLElement>(
        '[data-layer-id="' + CSS.escape(id) + '"] [aria-haspopup="menu"]',
      ) ?? null;
    setRemoval({ id, name, origin });
  }

  function replay(direction: Direction) {
    const step = steps[direction];
    if (!step || removal || state.activeEdit) return;
    inspect(step.blocked ? direction : null);
    if (step.blocked) return;
    if (step.removes && step.layer) {
      const { id, name } = step.layer;
      const origin = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      setRemoval({ id, name, origin, history: { direction, entry: step.entry } });
    } else {
      dispatch({ type: "history/replay", direction });
    }
  }

  const keyDown = useEffectEvent((event: KeyboardEvent) => {
    const direction = historyShortcut(event);
    if (!direction || removal || !(event.target instanceof Element)) return;
    if (event.target !== document.body && !root.current?.contains(event.target)) return;
    if (event.target.closest('input,textarea,select,[contenteditable],form,dialog,[role="menu"]'))
      return;
    event.preventDefault();
    replay(direction);
  });
  useEffect(() => {
    document.addEventListener("keydown", keyDown);
    return () => document.removeEventListener("keydown", keyDown);
  }, []);

  function resolve(confirm: boolean) {
    if (!removal) return;
    const { id, history, origin, name } = removal;
    const layer = state.page.layers.find((layer) => layer.id === id);
    const step = history && steps[history.direction];
    const current = !history || (step?.entry === history.entry && !step.blocked);
    if (confirm && current && layer?.name === name && canRemoveLayer(state.page, layer)) {
      dispatch(
        history
          ? { type: "history/replay", direction: history.direction, confirmed: history.entry }
          : { type: "layer/deleteConfirmed", id },
      );
      returnFocus.current = "selection";
    } else {
      returnFocus.current = origin;
    }
    setRemoval(null);
  }

  useLayoutEffect(() => {
    if (removal || !returnFocus.current) return;
    const target =
      returnFocus.current === "selection"
        ? root.current?.querySelector<HTMLElement>('[data-layer-id] [aria-pressed="true"]')
        : returnFocus.current;
    target?.focus();
    returnFocus.current = null;
  }, [removal]);

  return {
    root,
    requestDelete,
    removal,
    resolve,
    controls: { steps, inspect, inspected, replay, busy: !!state.activeEdit },
  };
}
