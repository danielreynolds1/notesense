import { baseKeymap, selectAll, setBlockType, toggleMark } from "prosemirror-commands";
import { keymap } from "prosemirror-keymap";
import { liftListItem, splitListItemKeepMarks, wrapInList } from "prosemirror-schema-list";
import { TextSelection, type Command, type EditorState } from "prosemirror-state";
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
  return (state, dispatch, view) => {
    const align = state.selection.$from.parent.attrs.align;
    const command = level
      ? setBlockType(nodes.heading, { level, align })
      : setBlockType(nodes.paragraph, { align });
    return command(state, dispatch, view);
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
function currentList(state: EditorState) {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type === nodes.ordered_list || node.type === nodes.bullet_list)
      return { node, pos: $from.before(depth) };
  }
  return null;
}

export function toggleList(type: List): Command {
  return (state, dispatch, view) => {
    const list = currentList(state);
    if (!list) return wrapInList(nodes[type])(state, dispatch, view);
    if (list.node.type === nodes[type]) return liftListItem(nodes.list_item)(state, dispatch, view);
    dispatch?.(state.tr.setNodeMarkup(list.pos, nodes[type]));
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
  const { from, to, $from, empty } = state.selection;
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
    list: currentList(state)?.node.type.name,
  };
}
