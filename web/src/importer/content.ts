import type { Illustration } from "../model/background";

export type Width = { px: number } | { percent: number };
export type Style = {
  width?: Width;
  height?: number;
  padding?: number;
  border?: number;
  edge?: string;
  fill?: string;
  colour?: string;
  size?: number;
  align?: "left" | "center" | "right";
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  script?: "sub" | "sup";
  mono?: boolean;
  preserve?: boolean;
};

export type Block = {
  kind:
    | "flow"
    | "heading"
    | "paragraph"
    | "item"
    | "quote"
    | "inline"
    | "table"
    | "row"
    | "cell"
    | "image"
    | "text"
    | "break";
  children: Block[];
  style: Style;
  key?: string;
  text?: string;
  marker?: string;
  columns?: (Width | undefined)[];
  illustration?: Illustration;
};

export function block(kind: Block["kind"], children: Block[] = [], style: Style = {}): Block {
  return { kind, children, style };
}
export function isInline(node: Block) {
  return ["text", "break", "inline", "image"].includes(node.kind);
}
export function literal(text: string, style: Style = {}): Block {
  return { ...block("text", [], style), text };
}
export function heading(level: number): Style {
  return { bold: true, size: [32, 26, 22, 20, 18, 16][level - 1] ?? 16 };
}
export function words(node: Block): string {
  return node.text ?? node.children.map(words).join("");
}

export class Content {
  title = "";
  blocks: Block[] = [];
  readonly warnings: string[] = [];
  readonly images: { node: Block; source: string }[] = [];
  private readonly keys = new Map<string, Block | null>();

  warn(message: string) {
    if (this.warnings.length >= 100) {
      if (this.warnings.length === 100)
        this.warnings.push("Further import notices have been omitted.");
    } else if (!this.warnings.includes(message)) this.warnings.push(message);
  }
  image(source: string, alt: string, style: Style = {}) {
    const node = { ...block("image", [], style), text: alt.slice(0, 1024) };
    this.images.push({ node, source });
    return node;
  }
  declare(key: string, node: Block | null) {
    if (!key.trim() || key.length > 256) {
      this.warn("Ignored a blank or oversized anchor.");
      return;
    }
    if (this.keys.has(key)) {
      const first = this.keys.get(key);
      if (first) delete first.key;
      this.keys.set(key, null);
      this.warn("Duplicate anchor ignored: " + key);
      return;
    }
    this.keys.set(key, node);
    if (node) node.key = key;
    else this.warn("No supported block for anchor " + key + ".");
  }
  finish(blocks: Block[]) {
    this.blocks = blocks;
    const hasContent = (node: Block): boolean =>
      node.kind === "image" ||
      node.kind === "cell" ||
      !!node.text?.trim() ||
      node.children.some(hasContent);
    if (!blocks.some(hasContent))
      throw new Error("No displayable content was found in this document.");
    this.title = this.title.trim().replace(/\s+/g, " ").slice(0, 200);
    return this;
  }
}

export function textChunks(text: string, preserve = false) {
  if (text.length > 1_000_000) throw new Error("Shorten this text block before importing.");
  return (preserve ? text.match(/[^\n]+|\n/g) : text.match(/[^ \t\r\n\f]+|[ \t\r\n\f]+/g)) ?? [];
}
