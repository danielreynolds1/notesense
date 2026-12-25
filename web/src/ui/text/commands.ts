import { baseKeymap, selectAll, toggleMark } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { liftListItem, splitListItemKeepMarks, wrapInList } from "prosemirror-schema-list";
import { AllSelection, TextSelection, type Command, type EditorState } from "prosemirror-state";
import type { Alignment } from "../../model/text";
import { textSchema } from "./schema";

const { nodes, marks } = textSchema;
export const bold = toggleMark(marks.bold);
export const italic = toggleMark(marks.italic);
export const underline = toggleMark(marks.underline);

const hardBreak: Command = (state, dispatch) => {
  dispatch?.(state.tr.replaceSelectionWith(nodes.hard_break.create()).scrollIntoView());
  return true;
};

export function textKeymaps() {
  return [
    keymap({
      "Ctrl-a": selectAll,
      "Meta-a": selectAll,
      "Ctrl-Home": (state, dispatch) => {
        dispatch?.(state.tr.setSelection(TextSelection.atStart(state.doc)));
        return true;
      },
      "Ctrl-End": (state, dispatch) => {
        dispatch?.(state.tr.setSelection(TextSelection.atEnd(state.doc)));
        return true;
      },
      "Ctrl-b": bold,
      "Ctrl-i": italic,
      "Ctrl-u": underline,
      "Meta-b": bold,
      "Meta-i": italic,
      "Meta-u": underline,
      "Shift-Enter": hardBreak,
      Enter: splitListItemKeepMarks(nodes.list_item),
    }),
    keymap(baseKeymap),
  ];
}

export function setHeading(level: number): Command {
  return (state, dispatch) => {
    const { from, to } = state.selection;
    const tr = state.tr.setBlockType(from, to, level ? nodes.heading : nodes.paragraph, (node) =>
      level ? { level, align: node.attrs.align } : { align: node.attrs.align },
    );
    if (!tr.docChanged) return false;
    dispatch?.(tr);
    return true;
  };
}

export function setAlignment(align: Alignment): Command {
  return (state, dispatch) => {
    const { from, to } = state.selection;
    const tr = state.tr;
    state.doc.nodesBetween(from, to, (node, pos) => {
      if (node.isTextblock && node.attrs.align !== align) {
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, align });
      }
    });
    if (!tr.docChanged) return false;
    dispatch?.(tr);
    return true;
  };
}

type List = "ordered_list" | "bullet_list";

// Select All spans the document root. Formatting and list commands need
// positions inside the first and last editable blocks.
function textRange({ doc, selection }: EditorState) {
  return selection instanceof AllSelection
    ? TextSelection.create(doc, TextSelection.atStart(doc).from, TextSelection.atEnd(doc).to)
    : selection;
}

function currentList({ $from, $to }: EditorState["selection"]) {
  for (let depth = $from.sharedDepth($to.pos); depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type === nodes.ordered_list || node.type === nodes.bullet_list)
      return { node, pos: $from.before(depth) };
  }
  return null;
}

export function toggleList(type: List): Command {
  return (state, dispatch, view) => {
    const range = textRange(state);
    const selected = range === state.selection ? state : state.apply(state.tr.setSelection(range));
    const list = currentList(range);
    if (!list) return wrapInList(nodes[type])(selected, dispatch, view);
    if (list.node.type === nodes[type])
      return liftListItem(nodes.list_item)(selected, dispatch, view);
    dispatch?.(selected.tr.setNodeMarkup(list.pos, nodes[type]));
    return true;
  };
}

export function setStyle(style: { size: number } | { colour: string }): Command {
  const type = "size" in style ? marks.size : marks.colour;
  const mark = type.create(style);
  return (state, dispatch) => {
    const { from, to, empty } = state.selection;
    const tr = state.tr;
    if (empty) tr.addStoredMark(mark);
    else tr.addMark(from, to, mark);
    dispatch?.(tr);
    return true;
  };
}

export function formatting(state: EditorState) {
  const range = textRange(state);
  const { from, to, $from, empty } = range;
  const active =
    state.storedMarks ?? (empty ? $from.marks() : ($from.nodeAfter?.marks ?? $from.marks()));
  const enabled = (name: "bold" | "italic" | "underline") =>
    empty ? !!marks[name].isInSet(active) : state.doc.rangeHasMark(from, to, marks[name]);
  return {
    bold: enabled("bold"),
    italic: enabled("italic"),
    underline: enabled("underline"),
    size: (marks.size.isInSet(active)?.attrs.size ?? 16) as number,
    colour: (marks.colour.isInSet(active)?.attrs.colour ?? "#232333") as string,
    align: ($from.parent.attrs.align ?? "left") as Alignment,
    heading: ($from.parent.attrs.level ?? 0) as number,
    list: currentList(range)?.node.type.name,
  };
}
