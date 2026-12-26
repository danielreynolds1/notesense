import type { Layout, Source } from "../model/background";
import { isInline, textChunks, type Block } from "./content";
import { passiveContent } from "./passive";

export type Printed =
  | { kind: "run"; text: string }
  | { kind: "image"; alt: string; caption: boolean };

export function printed(layout: Layout) {
  if (layout.version !== 1) throw new Error("Unsupported layout");
  const records: Printed[] = [];
  for (const item of layout.drawings) {
    if (item.kind === "run") records.push({ kind: "run", text: item.text });
    else if (item.kind === "image")
      records.push({
        kind: "image",
        alt: item.alt,
        caption:
          !item.asset &&
          !!item.alt &&
          item.bounds.right - item.bounds.left >= 40 - 1e-8 &&
          item.bounds.bottom - item.bounds.top >= 24 - 1e-8,
      });
  }
  return records;
}

// Reconstruct logical boundaries from the accepted converter. Require the
// same visible runs, in order, allowing a missing gap where a line wrapped
// and a long token split across glyph runs. Never join neighbouring cells.
export function readable(source: Source, records: readonly Printed[]) {
  const { blocks } = passiveContent(source);
  const result: string[] = [];
  let cursor = 0;
  let line = "";
  let space = false;
  function check(ok: unknown): asserts ok {
    if (!ok) throw new Error("Source and approved text differ");
  }
  function finish() {
    if (line.trim()) result.push(line);
    line = "";
    space = false;
  }
  function gap() {
    if (!space) return;
    const record = records[cursor];
    if (record?.kind === "run" && record.text === " ") cursor++;
    if (line) line += " ";
    space = false;
  }
  function word(value: string) {
    gap();
    let offset = 0;
    while (offset < value.length) {
      const record = records[cursor++];
      check(record?.kind === "run" && record.text.length && value.startsWith(record.text, offset));
      offset += record.text.length;
    }
    line += value;
  }
  function visit(node: Block, inherited: boolean) {
    const preserve = node.style.preserve ?? inherited;
    if (node.kind === "text") {
      for (const part of textChunks(node.text ?? "", preserve)) {
        if (!preserve && /^[ \t\r\n\f]/.test(part)) space = true;
        else if (part === "\n") finish();
        else word(part.replaceAll("\t", "    "));
      }
    } else if (node.kind === "break") finish();
    else if (node.kind === "image") {
      gap();
      finish();
      const image = records[cursor++];
      check(image?.kind === "image" && image.alt === (node.text ?? ""));
      if (image.caption) {
        word(image.alt.slice(0, 128));
        finish();
      }
    } else {
      const boundary = !isInline(node);
      if (boundary) finish();
      if (node.marker) {
        word(node.marker);
        finish();
      }
      for (const child of node.children) visit(child, preserve);
      if (boundary) finish();
    }
  }
  for (const node of blocks) visit(node, false);
  finish();
  check(cursor === records.length);
  return result;
}
