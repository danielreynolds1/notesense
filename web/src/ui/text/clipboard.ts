import DOMPurify from "dompurify";
import { Fragment, Slice, type Node as TextNode } from "prosemirror-model";
import type { EditorProps } from "prosemirror-view";
import { textSchema } from "./schema";

const allowedStyles = [
  "color",
  "font-size",
  "font-weight",
  "font-style",
  "text-align",
  "text-decoration",
  "text-decoration-line",
];

// Clean the detached fragment before ProseMirror parses it. The schema then
// converts the supported styles to validated marks and block attributes.
export function cleanClipboard(html: string) {
  const content = DOMPurify.sanitize(html, {
    ALLOWED_TAGS: [
      "p",
      "div",
      "h1",
      "h2",
      "h3",
      "h4",
      "h5",
      "h6",
      "br",
      "ul",
      "ol",
      "li",
      "strong",
      "b",
      "i",
      "em",
      "u",
      "span",
    ],
    ALLOWED_ATTR: ["style", "align", "start"],
    ALLOW_DATA_ATTR: false,
    ALLOW_ARIA_ATTR: false,
    RETURN_DOM_FRAGMENT: true,
  });
  if (!content) return "";
  let colours: CanvasRenderingContext2D | null = null;
  for (const element of content.querySelectorAll<HTMLElement>("[style]")) {
    const values = allowedStyles.map((key) => [key, element.style.getPropertyValue(key)] as const);
    element.removeAttribute("style");
    for (const [key, value] of values) {
      if (!value || /url\(|var\(/i.test(value)) continue;
      if (key === "color" && /^[a-z]+$/i.test(value)) {
        // Resolve CSS names to opaque sRGB without mounting clipboard nodes.
        if (value.toLowerCase() === "currentcolor") continue;
        colours ??= document.createElement("canvas").getContext("2d");
        if (!colours) continue;
        colours.fillStyle = "transparent";
        colours.fillStyle = value;
        if (colours.fillStyle.startsWith("#")) element.style.color = colours.fillStyle;
      } else element.style.setProperty(key, value);
    }
  }
  const container = document.createElement("div");
  container.append(content);
  return container.innerHTML;
}

export const clipboard: EditorProps = {
  transformPastedHTML: cleanClipboard,
  clipboardTextParser(text, context, _plain, view) {
    const marks = view.state.storedMarks ?? context.marks();
    const inline: TextNode[] = [];
    text.split(/\r\n?|\n/).forEach((line, index) => {
      if (index) inline.push(textSchema.nodes.hard_break.create());
      if (line) inline.push(textSchema.text(line, marks));
    });
    return new Slice(Fragment.fromArray(inline), 0, 0);
  },
  handlePaste(view, event, slice, plain) {
    if (!slice.content.size) {
      const text = event.clipboardData?.getData("text/plain");
      if (text) return view.pasteText(text);
      return true;
    }
    const { $from, empty } = view.state.selection;
    // Keep the first block's heading, alignment and list structure when pasting
    // into an empty paragraph. An open slice would adopt the destination block.
    if (
      !plain &&
      empty &&
      $from.depth === 1 &&
      !$from.parent.content.size &&
      slice.content.firstChild?.isBlock
    ) {
      view.dispatch(
        view.state.tr
          .replaceWith($from.before(), $from.after(), slice.content)
          .setMeta("paste", true)
          .scrollIntoView(),
      );
      return true;
    }
    return false;
  },
};
