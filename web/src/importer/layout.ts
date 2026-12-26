import type { Drawing, Layout, Region } from "../model/background";
import type { Bounds } from "../model/geometry";
import { isInline, literal, type Block, type Content, type Style } from "./content";
import { Lines, typography, type Output } from "./lines";
import { dimension, requiredWidth, tableWidth } from "./table";
import { Typesetter } from "./typography";

function decorate(bounds: Bounds, style: Style, paint: Drawing[]) {
  if (bounds.right <= bounds.left || bounds.bottom <= bounds.top) return;
  if (style.fill) paint.push({ kind: "rect", bounds, colour: style.fill });
  const t = style.border;
  if (!t) return;
  const colour = style.edge ?? "#98a0af";
  const { left, top, right, bottom } = bounds;
  for (const strip of [
    { ...bounds, bottom: top + t },
    { ...bounds, top: bottom - t },
    { ...bounds, right: left + t },
    { ...bounds, left: right - t },
  ])
    paint.push({ kind: "rect", bounds: strip, colour });
}

export function layout(content: Content): Layout {
  const type = new Typesetter(content);
  // Reserve each box's place in paint order before measuring its children.
  // This lets a late, tall cell set the height of every cell on the row.
  const records: (Drawing | Drawing[])[] = [];
  const regions: Region[] = [];
  const output: Output = {
    type,
    draw: (item) => {
      if (records.length >= 400_000)
        throw new Error("Simplify the report layout before importing.");
      records.push(item);
    },
    region: (region) => {
      const { left, top, right, bottom } = region.bounds;
      if (right > left && bottom > top) regions.push(region);
      else content.warn("Ignored an anchor without a usable area: " + region.key);
    },
  };
  function reserve(node: Block) {
    const paint: Drawing[] = [];
    records.push(paint);
    return (bounds: Bounds, style: Style) => {
      decorate(bounds, style, paint);
      if (node.key) output.region({ key: node.key, bounds });
    };
  }
  function table(node: Block, left: number, top: number, basis: number, base: Style) {
    const finish = reserve(node);
    const { width, columns } = tableWidth(node, basis, content);
    const right = left + width;
    let y = top;
    for (const row of node.children) {
      const close = reserve(row);
      const inherited = { ...base, ...typography(row.style) };
      let x = left;
      let bottom = y + (row.style.height ?? 0);
      const cells = row.children.map((cell, i) => {
        const end = reserve(cell);
        const style = {
          border: node.style.border ?? 1,
          edge: node.style.edge ?? "#98a0af",
          ...cell.style,
        };
        const padding = (style.padding ?? 6) + style.border;
        const span = columns[i]!;
        const space = span - 2 * padding;
        if (space <= 0)
          throw new Error("Increase the width of a table cell or reduce its padding.");
        const start = x;
        const textStyle = { ...inherited, ...typography(style) };
        const last = flow(cell.children, start + padding, y + padding, space, textStyle);
        const minimum = (textStyle.size ?? 16) * 1.4 + 2 * padding;
        bottom = Math.max(bottom, y + minimum, y + (style.height ?? 0), last + padding);
        x += span;
        const edge = x;
        return () => end({ left: start, right: edge, top: y, bottom }, style);
      });
      for (const cell of cells) cell();
      close({ left, right, top: y, bottom }, row.style);
      y = bottom;
    }
    finish({ left, top, right, bottom: y }, node.style);
    return y;
  }
  function flow(nodes: Block[], left: number, top: number, width: number, parent: Style): number {
    let y = top;
    let lines = new Lines(output, left, y, width, parent);
    for (const node of nodes) {
      if (isInline(node)) {
        lines.add(node);
        continue;
      }
      y = lines.finish();
      const style = node.style;
      const base = { ...parent, ...typography(style) };
      if (node.kind === "table") {
        y = table(node, left, y, width, base) + 10;
      } else {
        const close = reserve(node);
        const span = Math.min(dimension(style.width, width) ?? width, width);
        const start = y;
        const padding = (style.padding ?? 0) + (style.border ?? 0);
        const marker = node.marker;
        const indent = marker
          ? Math.max(28, type.measure(marker, base).width + 8)
          : node.kind === "quote"
            ? 20
            : 0;
        const available = span - indent - 2 * padding;
        if (available <= 0) throw new Error("Increase the width of a block or reduce nesting.");
        if (marker) {
          const label = new Lines(output, left + padding, start + padding, indent, base);
          label.add(literal(marker));
          y = label.finish();
        }
        const end = flow(node.children, left + padding + indent, start + padding, available, base);
        const paragraph = node.kind === "paragraph" || node.kind === "heading";
        const minimum = paragraph ? (base.size ?? 16) * 1.4 : 0;
        y = Math.max(
          y + padding,
          end + padding,
          start + minimum + 2 * padding,
          start + (style.height ?? 0),
        );
        const bounds = { left, top: start, right: left + span, bottom: y };
        close(bounds, style);
        if (node.kind === "quote" && y > start)
          output.draw({ kind: "rect", bounds: { ...bounds, right: left + 3 }, colour: "#9a9db4" });
        if (paragraph) y += node.kind === "heading" ? 14 : 8;
        if (node.kind === "item") y += 3;
      }
      lines = new Lines(output, left, y, width, parent);
    }
    return lines.finish();
  }
  const width = requiredWidth(content.blocks);
  const bottom = flow(content.blocks, -width / 2, 32, width, {}) + 32;
  if (!Number.isFinite(bottom) || bottom > 5_000_000)
    throw new Error("Shorten the document before importing.");
  const drawings = records.flat();
  if (drawings.length > 400_000) throw new Error("Simplify the report layout before importing.");
  if (!drawings.length) throw new Error("The document has no visible content.");
  return {
    version: 1,
    bounds: { left: -width / 2 - 32, top: 0, right: width / 2 + 32, bottom },
    drawings,
    outlines: type.outlines,
    regions,
  };
}
