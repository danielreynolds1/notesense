import { redo, redoDepth, undo, undoDepth } from "prosemirror-history";
import type { Command, EditorState } from "prosemirror-state";
import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch } from "react";
import type { Direction } from "../../editor/history";
import type { EditorAction } from "../../editor/reducer";
import type { TextSession } from "../../editor/text";
import { project, type Viewport } from "../../model/viewport";
import { createTextEditor, type TextEditor } from "./createTextEditor";

export type LocalHistory = { undo: boolean; redo: boolean; replay: (direction: Direction) => void };
export type EditingSurface = NonNullable<ReturnType<typeof useTextSession>["surface"]>;

function inEditor(element: EventTarget | null) {
  return (
    element instanceof Element &&
    !!element.closest("[data-text-editor],[data-format],[data-history],[data-preserve-text]")
  );
}

export function useTextSession(
  session: TextSession | null,
  view: Viewport,
  send: Dispatch<EditorAction>,
) {
  const active = useRef<{ id: string; editor: TextEditor } | null>(null);
  const [snapshot, update] = useState<{ id: string; state: EditorState } | null>(null);

  const finish = useCallback(
    (returnToCanvas = false) => {
      const current = active.current;
      if (!current) return;
      active.current = null;
      const { editor, id } = current;
      const box = editor.finish();
      send({ type: "text/finish", id, box });
      update(null);
      if (returnToCanvas)
        editor.view.dom
          .closest<HTMLElement>('[role="application"]')
          ?.focus({ preventScroll: true });
    },
    [send],
  );

  // Dispatch the finish before the action that can change its target, including
  // programmatic controls that don't move DOM focus.
  const dispatch = useCallback(
    (action: EditorAction) => {
      if (
        action.type.startsWith("layer/") ||
        action.type === "view/revision" ||
        action.type === "background/append" ||
        action.type === "tool/select" ||
        action.type === "text/start"
      )
        finish();
      send(action);
    },
    [finish, send],
  );

  const mount = useCallback(
    (host: HTMLDivElement | null) => {
      if (!host || !session) return;
      const { id, at, position, width } = session;
      const rect = host.getBoundingClientRect();
      const zoom = rect.width / width;
      const editor = createTextEditor(host, {
        ...session,
        ...(at && {
          caret: {
            x: rect.left + (at.x - position.x) * zoom,
            y: rect.top + (at.y - position.y) * zoom,
          },
        }),
        onChange: (state) => update({ id, state }),
        onFinish: () => finish(true),
      });
      active.current = { id, editor };
      return () => {
        if (active.current?.editor === editor) active.current = null;
        editor.destroy();
      };
    },
    [session, finish],
  );

  useEffect(() => {
    if (!session) return;
    const leave = (event: FocusEvent | PointerEvent) => {
      if (event instanceof PointerEvent && (!event.isPrimary || event.button !== 0)) return;
      if (!inEditor(event.target)) finish();
    };
    const blur = (event: FocusEvent) => {
      if (event.relatedTarget || !inEditor(event.target)) return;
      // A command can temporarily blur the field while restoring its range.
      queueMicrotask(() => {
        if (
          !document.hidden &&
          active.current?.id === session.id &&
          !inEditor(document.activeElement)
        )
          finish();
      });
    };
    document.addEventListener("pointerdown", leave, true);
    document.addEventListener("focusin", leave, true);
    document.addEventListener("focusout", blur, true);
    return () => {
      document.removeEventListener("pointerdown", leave, true);
      document.removeEventListener("focusin", leave, true);
      document.removeEventListener("focusout", blur, true);
    };
  }, [session, finish]);

  const surface = useMemo(
    () =>
      session
        ? { session, mount, position: project(view, session.position), zoom: view.zoom }
        : null,
    [session, mount, view],
  );
  const state = session && snapshot?.id === session.id ? snapshot.state : null;
  const run = (command: Command) => active.current?.editor.run(command);
  const local: LocalHistory | null = state
    ? {
        undo: undoDepth(state) > 0,
        redo: redoDepth(state) > 0,
        replay: (direction) => run(direction === "undo" ? undo : redo),
      }
    : null;

  async function pastePlain() {
    const current = active.current;
    if (!current) return;
    const text = await navigator.clipboard.readText();
    if (current === active.current) current.editor.pastePlain(text);
  }

  return {
    finish,
    dispatch,
    surface,
    local,
    controls: state
      ? {
          state,
          run,
          pastePlain,
          focus: () => active.current?.editor.view.focus(),
          done: () => finish(true),
        }
      : null,
  };
}
