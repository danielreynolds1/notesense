import { Schema, type MarkSpec, type NodeSpec, type Node as TextNode } from "prosemirror-model";
import { alignments, type TextDocument } from "../model/text";

function validate(accept: (value: unknown) => boolean) {
  return (value: unknown) => {
    if (!accept(value)) throw new RangeError("Invalid text formatting");
  };
}

export const validAlign = (value: unknown) => alignments.some((alignment) => value === alignment);
export const validSize = (value: unknown) => typeof value === "number" && value >= 8 && value <= 96;
export const validColour = (value: unknown) =>
  typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value);
const align = { default: "left", validate: validate(validAlign) };

// Both readers use exactly these content expressions, attributes and mark order.
// Only the editor adds DOM parsing and presentation.
export const nodes = {
  doc: { content: "block+" },
  paragraph: { content: "inline*", group: "block", attrs: { align } },
  heading: {
    group: "block",
    content: "inline*",
    defining: true,
    attrs: {
      align,
      level: {
        default: 1,
        validate: validate((n) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 6),
      },
    },
  },
  bullet_list: { group: "block", content: "list_item+" },
  ordered_list: {
    group: "block",
    content: "list_item+",
    attrs: { order: { default: 1, validate: validate((v) => Number.isSafeInteger(v)) } },
  },
  list_item: { defining: true, content: "paragraph block*" },
  text: { group: "inline" },
  hard_break: { inline: true, group: "inline", selectable: false },
} satisfies Record<string, NodeSpec>;

export const marks = {
  bold: {},
  italic: {},
  underline: {},
  size: { attrs: { size: { validate: validate(validSize) } } },
  colour: { attrs: { colour: { validate: validate(validColour) } } },
} satisfies Record<string, MarkSpec>;

export const textSchema = new Schema({ nodes, marks });

export function reader(schema: Schema) {
  return (value: unknown): TextNode => {
    const doc = schema.nodeFromJSON(value);
    if (doc.type !== schema.topNodeType) throw new RangeError("Expected a text document");
    doc.check();
    return doc;
  };
}
export const readDocument = reader(textSchema);

// ProseMirror serializes marks in schema order and fills default attributes.
export function textDocument(doc: TextNode): TextDocument | null {
  if (!doc.textContent.trim()) return null;
  doc.check();
  return doc.toJSON() as TextDocument;
}
