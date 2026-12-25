import { markerSyntax, markerTree } from "./markers";
import { parse, type DefaultTreeAdapterTypes } from "parse5";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmTable } from "micromark-extension-gfm-table";
import { gfmTableFromMarkdown } from "mdast-util-gfm-table";
import type { Nodes } from "mdast";
import type { Source } from "../model/background";
import { checkSize } from "./client";

function checkStructure(root: DefaultTreeAdapterTypes.Node | Nodes) {
  let count = 0;
  function visit(node: typeof root, depth: number) {
    if (++count > 50_000 || depth > 64)
      throw new Error("Reduce the document to 50,000 nodes and 64 levels of nesting.");
    if ("children" in node) for (const child of node.children) visit(child, depth + 1);
    if ("childNodes" in node) for (const child of node.childNodes) visit(child, depth + 1);
    if ("content" in node && "tagName" in node && node.tagName === "template")
      visit(node.content, depth + 1);
  }
  visit(root, 0);
}

export function readSource(source: Source) {
  checkSize(source.bytes.length);
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(source.bytes);
  } catch {
    throw new Error("Save the document as UTF-8 before importing.");
  }
  if (!text.trim()) throw new Error("This document is empty.");
  if (text.includes("\0")) throw new Error("Expected a UTF-8 text document.");
  if (source.format === "html") {
    const root = parse(text);
    checkStructure(root);
    return { format: source.format, root };
  }
  if (source.format !== "markdown") throw new Error("Choose HTML or Markdown.");
  const root = fromMarkdown(text, {
    extensions: [markerSyntax, gfmTable()],
    mdastExtensions: [markerTree, gfmTableFromMarkdown()],
  });
  checkStructure(root);
  return { format: source.format, root };
}
