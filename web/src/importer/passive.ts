import type { Source } from "../model/background";
import { htmlContent } from "./html";
import { markdownContent } from "./markdown";
import { readSource } from "./read";

// Stops before any image decoding, font shaping or layout.
export function passiveContent(source: Source) {
  const tree = readSource(source);
  return tree.format === "html" ? htmlContent(tree.root) : markdownContent(tree.root);
}
