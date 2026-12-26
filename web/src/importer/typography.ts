import type { Glyph, PathCommand as FontCommand } from "fontkit/core";
import type { Drawing, Outline, PathCommand } from "../model/background";
import type { Content, Style } from "./content";
import { font, type Face } from "./fonts";

type Run = Extract<Drawing, { kind: "run" }>;
export type Word = {
  width: number;
  ascent: number;
  descent: number;
  style: Style;
  text: string;
  size: number;
  glyphs: Run["glyphs"];
};

function outline(command: FontCommand, units: number): PathCommand {
  const [x = 0, y = 0, a = 0, b = 0, c = 0, d = 0] = command.args.map((n) => n / units);
  switch (command.command) {
    case "moveTo":
      return ["M", x, y];
    case "lineTo":
      return ["L", x, y];
    case "quadraticCurveTo":
      return ["Q", x, y, a, b];
    case "bezierCurveTo":
      return ["C", x, y, a, b, c, d];
    case "closePath":
      return ["Z"];
  }
}

function faceName(style: Style): Face {
  if (style.mono) return "mono";
  if (style.bold) return style.italic ? "boldItalic" : "bold";
  return style.italic ? "italic" : "regular";
}

export class Typesetter {
  private readonly ids = new Map<string, number>();
  readonly outlines: Outline[] = [];
  private remaining = 200_000;
  private commands = 0;
  private readonly cache = new Map<string, Omit<Word, "style">>();
  constructor(private content: Content) {}

  private register(face: Face, glyph: Glyph, units: number) {
    const key = face + "-" + glyph.id;
    let index = this.ids.get(key);
    if (index === undefined) {
      index = this.outlines.length;
      const path = glyph.path.commands;
      this.commands += path.length;
      if (this.commands > 500_000) throw new Error("Too many different glyph outlines.");
      this.outlines.push(path.map((c) => outline(c, units)));
      this.ids.set(key, index);
    }
    return index;
  }

  measure(text: string, style: Style): Word {
    const face = faceName(style);
    const normal = style.size ?? 16;
    const size = style.script ? normal * 0.75 : normal;
    const key = face + "/" + size + "/" + (style.script ?? "") + "/" + text;
    const cached = this.cache.get(key);
    if (cached) return { ...cached, style };
    if (text.length > 200_000) throw new Error("Reduce the document to 200,000 glyphs.");
    const f = font(face);
    const scale = size / f.unitsPerEm;
    const offset =
      style.script === "sub" ? normal * 0.2 : style.script === "sup" ? -normal * 0.35 : 0;
    let x = 0;
    const run = f.layout(text);
    const glyphs = run.glyphs.map((glyph, i) => {
      if (!glyph.id)
        this.content.warn(
          "The bundled fonts cannot show every character. Check the preview for missing symbols.",
        );
      const pos = run.positions[i]!;
      const point = [
        this.register(face, glyph, f.unitsPerEm),
        x + pos.xOffset * scale,
        offset - pos.yOffset * scale,
      ] as const;
      x += pos.xAdvance * scale;
      return point;
    });
    const word = {
      text,
      glyphs,
      size,
      width: x,
      ascent: Math.max(normal, f.ascent * scale - offset),
      descent: Math.max(normal * 0.3, -f.descent * scale + offset),
    };
    if (this.cache.size < 4096 && text.length <= 128) this.cache.set(key, word);
    return { ...word, style };
  }

  write(word: Word, x: number, baseline: number, draw: (item: Drawing) => void) {
    this.remaining -= word.glyphs.length;
    if (this.remaining < 0) throw new Error("Reduce the document to 200,000 glyphs.");
    const { size, style, text, ascent, descent, width } = word;
    const colour = style.colour ?? "#202337";
    const bounds = {
      left: x,
      right: x + width,
      top: baseline - ascent,
      bottom: baseline + descent,
    };
    if (style.fill && width > 0) draw({ kind: "rect", colour: style.fill, bounds });
    draw({
      kind: "run",
      text,
      colour,
      size,
      bounds,
      glyphs: word.glyphs.map(([index, dx, dy]) => [index, x + dx, baseline + dy]),
    });
    const rule = (top: number) =>
      draw({ kind: "rect", colour, bounds: { ...bounds, top, bottom: top + size / 16 } });
    if (style.underline && width > 0) rule(baseline + size * 0.12);
    if (style.strike && width > 0) rule(baseline - size * 0.3);
  }
}
