import type { Attachment } from "./background";
import type { Bounds } from "./geometry";

export const initialTextWidth = 240;
export const minimumTextWidth = 48;
export const alignments = ["left", "center", "right", "justify"] as const;
export type Alignment = (typeof alignments)[number];

// The page owns plain, versioned values. A live editor only exists during input.
type Style =
  | { type: "bold" | "italic" | "underline" }
  | { type: "size"; attrs: { size: number } }
  | { type: "colour"; attrs: { colour: string } };
type Inline = Readonly<
  ({ type: "text"; text: string } | { type: "hard_break" }) & { marks?: readonly Style[] }
>;
type TextBlock =
  | Readonly<{
      type: "paragraph" | "heading";
      attrs: { align: Alignment; level?: number };
      content?: readonly Inline[];
    }>
  | Readonly<{
      type: "bullet_list" | "ordered_list";
      attrs?: { order: number };
      content: readonly { type: "list_item"; content: readonly TextBlock[] }[];
    }>;

export type TextDocument = Readonly<{ type: "doc"; content: readonly TextBlock[] }>;

export type TextBox = Readonly<{
  kind: "text";
  version: 1;
  id: string;
  binding?: Attachment;
  bounds: Bounds;
  doc: TextDocument;
}>;

export function createTextBox(id: string, bounds: Bounds, doc: TextDocument): TextBox {
  if (
    !Object.values(bounds).every(Number.isFinite) ||
    !(bounds.right > bounds.left && bounds.bottom > bounds.top)
  ) {
    throw new RangeError("A text box needs finite bounds with positive dimensions");
  }
  return { id, kind: "text", version: 1, bounds, doc };
}
