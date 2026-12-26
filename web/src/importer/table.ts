import type { Block, Content, Width } from "./content";

export function dimension(hint: Width | undefined, basis: number) {
  return hint && ("px" in hint ? hint.px : (hint.percent * basis) / 100);
}

export function tableWidth(table: Block, basis: number, content: Content) {
  const count = table.children[0]?.children.length ?? 0;
  if (!count || count > 256) throw new Error("Check the table columns.");
  const explicit = dimension(table.style.width, basis);
  const width = Math.min(explicit ?? basis, basis);
  if (explicit && explicit > basis) content.warn("Reduced a nested table to its containing width.");
  const widths: number[] = Array(count).fill(0);
  function propose(i: number, hint: Width | undefined) {
    const value = dimension(hint, width);
    if (!value) return;
    if (widths[i] && widths[i] !== value)
      content.warn("Conflicting column sizes use the first declared width.");
    else widths[i] = value;
  }
  table.columns?.forEach((w, i) => propose(i, w));
  for (const row of table.children) row.children.forEach((cell, i) => propose(i, cell.style.width));
  const assigned = widths.reduce((a, b) => a + b, 0);
  const free = widths.filter((w) => !w).length;
  if (assigned >= width && free)
    throw new Error("Reduce the column widths to leave room for every column in the table.");
  if (assigned > width) content.warn("Column widths were reduced proportionally to fit the table.");
  const factor = assigned > width || (explicit && !free) ? width / assigned : 1;
  const columns = widths.map((w) => (w ? w * factor : (width - assigned) / free));
  if (columns.some((w) => !Number.isFinite(w) || w <= 0))
    throw new Error("Invalid table dimensions.");
  return { columns, width: columns.reduce((a, b) => a + b, 0) };
}

export function requiredWidth(blocks: Block[]): number {
  let width = 800;
  for (const node of blocks) {
    const hint = node.style.width;
    if (hint && "px" in hint) width = Math.max(width, hint.px);
    if (node.kind === "table") {
      if (!hint) {
        const widths: number[] = [];
        for (const row of node.children)
          row.children.forEach((cell, i) => {
            const value = node.columns?.[i] ?? cell.style.width;
            if (value && "px" in value) widths[i] = Math.max(widths[i] ?? 0, value.px);
          });
        width = Math.max(
          width,
          widths.reduce((a, b) => a + b, 0),
        );
      }
    } else if (node.children.length) width = Math.max(width, requiredWidth(node.children));
  }
  if (width > 16384) throw new Error("Reduce the report width to 16,384 units or less.");
  return width;
}
