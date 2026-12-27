import { Schema } from "prosemirror-model";
import { bulletList, listItem, orderedList } from "prosemirror-schema-list";
import { marks, nodes, reader, validAlign, validColour, validSize } from "../../storage/textSchema";
export { textDocument } from "../../storage/textSchema";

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
    doc: nodes.doc,
    paragraph: {
      ...nodes.paragraph,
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
      ...nodes.heading,
      parseDOM: [1, 2, 3, 4, 5, 6].map((level) => ({
        tag: "h" + level,
        getAttrs: (element: HTMLElement) => ({ ...blockAttrs(element), level }),
      })),
      toDOM: ({ attrs }) => ["h" + attrs.level, { style: "text-align: " + attrs.align }, 0],
    },
    bullet_list: { ...bulletList, ...nodes.bullet_list },
    ordered_list: {
      ...orderedList,
      ...nodes.ordered_list,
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
    list_item: { ...listItem, ...nodes.list_item },
    text: nodes.text,
    hard_break: {
      ...nodes.hard_break,
      parseDOM: [{ tag: "br" }],
      toDOM: () => ["br"],
    },
  },
  marks: {
    bold: {
      ...marks.bold,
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
      ...marks.italic,
      parseDOM: [{ tag: "i" }, { tag: "em" }, { style: "font-style=italic" }],
      toDOM: () => ["em", 0],
    },
    underline: {
      ...marks.underline,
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
      ...marks.size,
      parseDOM: [{ style: "font-size", getAttrs: parseSize }],
      toDOM: ({ attrs }) => ["span", { style: "font-size: " + attrs.size + "px" }, 0],
    },
    colour: {
      ...marks.colour,
      parseDOM: [{ style: "color", getAttrs: parseColour }],
      toDOM: ({ attrs }) => ["span", { style: "color: " + attrs.colour }, 0],
    },
  },
});

export const readDocument = reader(textSchema);
