import { Schema, type Node as TextNode } from "prosemirror-model";
import { bulletList, listItem, orderedList } from "prosemirror-schema-list";
import { alignments, type TextDocument } from "../../model/text";

function validate(accept: (value: unknown) => boolean) {
  return (value: unknown) => {
    if (!accept(value)) throw new RangeError("Invalid text formatting");
  };
}

const validAlign = (value: unknown) => alignments.some((alignment) => value === alignment);
const validSize = (value: unknown) => typeof value === "number" && value >= 8 && value <= 96;
const validColour = (value: unknown) => typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value);
const align = { default: "left", validate: validate(validAlign) };

function blockAttrs(element: HTMLElement) {
  const value = element.style.textAlign || element.getAttribute("align");
  return { align: validAlign(value) ? value : "left" };
}

function parseColour(value: string) {
  if (validColour(value)) return { colour: value.toLowerCase() };
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(value);
  if (!rgb) return false;
  const colour =
    "#" +
    rgb
      .slice(1)
      .map((c) => Number(c).toString(16).padStart(2, "0"))
      .join("");
  return validColour(colour) ? { colour } : false;
}

function parseSize(value: string) {
  const match = /^([\d.]+)(px|pt)$/.exec(value);
  if (!match) return false;
  const size = Math.round(Number(match[1]) * (match[2] === "pt" ? 4 / 3 : 1));
  return validSize(size) ? { size } : false;
}

export const textSchema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: {
      content: "inline*",
      group: "block",
      attrs: { align },
      parseDOM: [
        { tag: "p", getAttrs: blockAttrs },
        {
          tag: "div",
          getAttrs: (element) =>
            element.querySelector("p,div,h1,h2,h3,h4,h5,h6,ul,ol") ? false : blockAttrs(element),
        },
      ],
      toDOM: ({ attrs }) => ["p", { style: "text-align: " + attrs.align }, 0],
    },
    heading: {
      group: "block",
      content: "inline*",
      defining: true,
      attrs: {
        align,
        level: {
          default: 1,
          validate: validate(
            (n) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 6,
          ),
        },
      },
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
        tag: "h" + level,
        getAttrs: (element: HTMLElement) => ({ ...blockAttrs(element), level }),
      })),
      toDOM: ({ attrs }) => ["h" + attrs.level, { style: "text-align: " + attrs.align }, 0],
    },
    bullet_list: { ...bulletList, group: "block", content: "list_item+" },
    ordered_list: {
      ...orderedList,
      group: "block",
      content: "list_item+",
      attrs: { order: { default: 1, validate: validate((v) => Number.isSafeInteger(v)) } },
      parseDOM: [
        {
          tag: "ol",
          getAttrs: (el) => {
            const start = Number(el.getAttribute("start") ?? "1");
            return { order: Number.isSafeInteger(start) ? start : 1 };
          },
        },
      ],
    },
    list_item: { ...listItem, content: "paragraph block*" },
    text: { group: "inline" },
    hard_break: {
      inline: true,
      group: "inline",
      selectable: false,
      parseDOM: [{ tag: "br" }],
      toDOM: () => ["br"],
    },
  },
  marks: {
    bold: {
      parseDOM: [
        { tag: "strong" },
        { tag: "b" },
        {
          style: "font-weight",
          getAttrs: (weight) => (/^(bold(er)?|[6-9]00)$/.test(weight) ? null : false),
        },
      ],
      toDOM: () => ["strong", 0],
    },
    italic: {
      parseDOM: [{ tag: "i" }, { tag: "em" }, { style: "font-style=italic" }],
      toDOM: () => ["em", 0],
    },
    underline: {
      parseDOM: [
        { tag: "u" },
        {
          style: "text-decoration",
          getAttrs: (value) => (value.includes("underline") ? null : false),
        },
        { style: "text-decoration-line=underline" },
      ],
      toDOM: () => ["u", 0],
    },
    size: {
      attrs: { size: { validate: validate(validSize) } },
      parseDOM: [{ style: "font-size", getAttrs: parseSize }],
      toDOM: ({ attrs }) => ["span", { style: "font-size: " + attrs.size + "px" }, 0],
    },
    colour: {
      attrs: { colour: { validate: validate(validColour) } },
      parseDOM: [{ style: "color", getAttrs: parseColour }],
      toDOM: ({ attrs }) => ["span", { style: "color: " + attrs.colour }, 0],
    },
  },
});

export function readDocument(value: unknown): TextNode {
  const doc = textSchema.nodeFromJSON(value);
  if (doc.type !== textSchema.topNodeType) throw new RangeError("Expected a text document");
  doc.check();
  return doc;
}

// ProseMirror serializes marks in schema order and fills default attributes.
export function textDocument(doc: TextNode): TextDocument | null {
  if (!doc.textContent.trim()) return null;
  doc.check();
  return doc.toJSON() as TextDocument;
}
