import { history, redo, undo } from "prosemirror-history";
import { EditorState, TextSelection, type Command } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import type { Point } from "../../model/geometry";
import { createTextBox, type TextBox } from "../../model/text";
import { historyShortcut } from "../historyShortcut";
import { clipboard } from "./clipboard";
import { textKeymaps } from "./commands";
import { measureTextSize } from "./layout";
import { readDocument, textDocument, textSchema } from "./schema";

type EditorOptions = {
  original: TextBox | null;
  itemId: string;
  position: Point;
  width: number;
  caret?: Point;
  onFinish: () => void;
  onChange: (state: EditorState) => void;
};

export type TextEditor = ReturnType<typeof createTextEditor>;

export function createTextEditor(host: HTMLElement, options: EditorOptions) {
  const { original, position, width, itemId, caret, onFinish, onChange } = options;
  const initial = EditorState.create({
    schema: textSchema,
    ...(original && { doc: readDocument(original.doc) }),
    plugins: [history(), ...textKeymaps()],
  });
  let settled = initial.doc;
  let composing = false;
  let closed = false;
  const view = new EditorView(host, {
    ...clipboard,
    state: initial,
    attributes: {
      class: "note-text",
      role: "textbox",
      "aria-label": "Edit text",
      "aria-multiline": "true",
    },
    handleScrollToSelection: () => true,
    handleDOMEvents: {
      compositionstart() {
        composing = true;
        return false;
      },
      compositionend() {
        composing = false;
        // The input method has confirmed this text. Some browsers deliver
        // the final input transaction after compositionend.
        settled = view.state.doc;
        return false;
      },
    },
    handleKeyDown(view, event) {
      if (event.isComposing || composing || view.composing) return false;
      const direction = historyShortcut(event);
      if (direction) {
        const command = direction === "undo" ? undo : redo;
        command(view.state, view.dispatch);
        // Even an exhausted local history owns this key.
        return true;
      }
      if (event.key === "Escape") {
        onFinish();
        return true;
      }
      return false;
    },
    dispatchTransaction(transaction) {
      if (closed) return;
      const state = view.state.apply(transaction);
      if (!composing) settled = state.doc;
      view.updateState(state);
      onChange(state);
    },
  });
  if (original) {
    const hit = caret && view.posAtCoords({ left: caret.x, top: caret.y });
    const selection = hit
      ? TextSelection.near(initial.doc.resolve(hit.pos))
      : TextSelection.atEnd(initial.doc);
    view.dispatch(view.state.tr.setSelection(selection));
  } else onChange(view.state);
  view.focus();

  function run(command: Command) {
    if (closed || composing || view.composing) return;
    command(view.state, view.dispatch, view);
    view.focus();
  }

  function finish() {
    closed = true;
    if (original && settled.eq(initial.doc)) return original;
    const doc = textDocument(settled);
    if (!doc) return null;
    const { x: left, y: top } = position;
    const size = measureTextSize(settled, width);
    return createTextBox(
      itemId,
      { left, top, right: left + size.width, bottom: top + size.height },
      doc,
    );
  }

  return {
    view,
    run,
    finish,
    destroy: () => {
      closed = true;
      view.destroy();
    },
    pastePlain(text: string) {
      if (closed || composing || !text) return;
      view.pasteText(text);
      view.focus();
    },
  };
}
