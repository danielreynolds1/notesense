import type { Drawing, Region } from "../model/background";
import type { Block, Style } from "./content";
import { imageSize } from "./images";
import { Typesetter, type Word } from "./typography";

export type Output = {
  draw: (drawing: Drawing) => void;
  region: (region: Region) => void;
  type: Typesetter;
};

type Inline = Word | { image: Block; width: number; ascent: number; descent: number };
const clusters = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// Inherit text attributes, leaving background paint and box geometry with
// their owner. Inline emphasis can span a line break.
export function typography(style: Style): Style {
  const {
    width: _width,
    height: _height,
    border: _border,
    edge: _edge,
    padding: _padding,
    fill: _fill,
    ...type
  } = style;
  return type;
}

export class Lines {
  private parts: Inline[] = [];
  private width = 0;
  private space: Style | undefined;
  private trailingBreak = false;
  constructor(
    private output: Output,
    private left: number,
    private top: number,
    private available: number,
    private base: Style,
  ) {}
  add(node: Block, parent = this.base) {
    const style = { ...parent, ...node.style };
    if (node.kind === "inline") {
      for (const child of node.children) this.add(child, style);
    } else if (node.kind === "break") this.lineBreak();
    else if (node.kind === "image") {
      const { width, height } = imageSize(node, this.available);
      this.addPiece({ image: node, width, ascent: height, descent: 0 });
    } else if (node.kind === "text") {
      const text = node.text ?? "";
      if (text.length > 1_000_000) throw new Error("Shorten this text block before importing.");
      const chunks = style.preserve
        ? text.match(/[^\n]+|\n/g)
        : text.match(/[^ \t\r\n\f]+|[ \t\r\n\f]+/g);
      for (const chunk of chunks ?? []) {
        if (!style.preserve && /^[ \t\r\n\f]/.test(chunk)) {
          this.space = style;
          continue;
        }
        if (chunk === "\n") {
          this.lineBreak();
          continue;
        }
        const token = chunk.replaceAll("\t", "    ");
        const word = this.output.type.measure(token, style);
        if (word.width <= this.available) {
          this.addPiece(word);
          continue;
        }
        for (const { segment } of clusters.segment(token)) {
          const glyph = this.output.type.measure(segment, style);
          if (glyph.width > this.available)
            throw new Error("A column is too narrow for its text. Increase its width.");
          this.addPiece(glyph);
        }
      }
    }
  }
  private addPiece(piece: Inline) {
    const gap = this.space && this.parts.length ? this.output.type.measure(" ", this.space) : null;
    if (this.parts.length && this.width + (gap?.width ?? 0) + piece.width > this.available)
      this.flush();
    else if (gap) {
      this.parts.push(gap);
      this.width += gap.width;
    }
    this.parts.push(piece);
    this.width += piece.width;
    this.space = undefined;
    this.trailingBreak = false;
  }
  private lineBreak() {
    this.flush(true);
    this.trailingBreak = true;
  }
  private flush(force = false) {
    this.space = undefined;
    if (!this.parts.length && !force) return;
    const size = this.base.size ?? 16;
    let up = 0,
      down = 0;
    for (const item of this.parts) {
      up = Math.max(up, item.ascent);
      down = Math.max(down, item.descent);
    }
    if (!this.parts.length) {
      up = size * 1.1;
      down = size * 0.3;
    }
    const baseline = this.top + up;
    const spare = this.available - this.width;
    let x =
      this.left +
      (this.base.align === "center" ? spare / 2 : this.base.align === "right" ? spare : 0);
    for (const item of this.parts) {
      if ("image" in item) {
        const bounds = {
          left: x,
          top: baseline - item.ascent,
          right: x + item.width,
          bottom: baseline,
        };
        this.output.draw({
          kind: "image",
          bounds,
          asset: item.image.illustration?.id ?? null,
          alt: item.image.text ?? "",
        });
        if (!item.image.illustration && item.image.text && item.width >= 40 && item.ascent >= 24) {
          const label = this.output.type.measure(item.image.text.slice(0, 128), { size: 12 });
          const fit = Math.min(1, (item.width - 12) / label.width);
          const caption = this.output.type.measure(label.text, {
            size: 12 * fit,
            colour: "#6b4c23",
          });
          this.output.type.write(
            caption,
            x + 6,
            bounds.top + item.ascent / 2 + caption.size / 3,
            this.output.draw,
          );
        }
        if (item.image.key) this.output.region({ key: item.image.key, bounds });
      } else this.output.type.write(item, x, baseline, this.output.draw);
      x += item.width;
    }
    this.top = baseline + down;
    this.width = 0;
    this.parts = [];
  }
  finish() {
    this.flush(this.trailingBreak);
    return this.top;
  }
}
