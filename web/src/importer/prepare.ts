import type { Source } from "../model/background";
import { htmlContent } from "./html";
import { resolveImages } from "./images";
import { markdownContent } from "./markdown";
import { readSource } from "./read";

export async function prepareContent(source: Source) {
  const tree = readSource(source);
  const content = tree.format === "html" ? htmlContent(tree.root) : markdownContent(tree.root);
  const assets = await resolveImages(content);
  return { content, assets };
}
