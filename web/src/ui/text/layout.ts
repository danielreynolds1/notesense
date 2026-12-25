import { DOMSerializer, type Node as TextNode } from "prosemirror-model";
import { createTextBox, minimumTextWidth, type TextBox } from "../../model/text";
import { readDocument, textSchema } from "./schema";

const serializer = DOMSerializer.fromSchema(textSchema);

export function displayText(element: HTMLElement, doc: TextNode) {
  const content = serializer.serializeFragment(doc.content);
  // Empty blocks and a final soft break occupy a line in the editable view.
  for (const block of content.querySelectorAll("p, h1, h2, h3, h4, h5, h6")) {
    let last = block.lastChild;
    while (last?.lastChild) last = last.lastChild;
    if (!last || last.nodeName === "BR") block.append(document.createElement("br"));
  }
  element.replaceChildren(content);
}

export function measureTextHeight(doc: TextNode, width: number) {
  const sample = document.createElement("div");
  sample.className = "note-text";
  sample.style.cssText = "position:fixed;left:0;top:0;visibility:hidden;pointer-events:none";
  sample.style.width = width + "px";
  sample.setAttribute("aria-hidden", "true");
  displayText(sample, doc);
  document.body.append(sample);
  try {
    return sample.getBoundingClientRect().height;
  } finally {
    sample.remove();
  }
}

export function resizeText(box: TextBox, requested: number, measured?: TextBox | null) {
  const width = Math.max(minimumTextWidth, requested);
  const { left, top } = box.bounds;
  if (!Number.isFinite(width) || width === box.bounds.right - left) return box;
  if (measured && measured.bounds.right === left + width) return measured;
  const height = measureTextHeight(readDocument(box.doc), width);
  return createTextBox(box.id, { left, top, right: left + width, bottom: top + height }, box.doc);
}
