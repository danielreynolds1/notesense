import type { DefaultTreeAdapterTypes as HTML } from "parse5";
import {
  block,
  Content,
  heading,
  isInline,
  literal,
  words,
  type Block,
  type Style,
} from "./content";
import { sourceStyle } from "./style";

const removed = new Set(
  "script style base link iframe frame frameset object embed audio video canvas svg math form input button select option textarea template noscript portal source".split(
    " ",
  ),
);
const convertible = new Set(
  "h1 h2 h3 h4 h5 h6 div p hr address section article main header footer pre br ul ol li blockquote img table thead tbody tfoot tr th td col colgroup caption a strong b em i u del s strike sub sup span font code small".split(
    " ",
  ),
);
const targets = new Set(
  "h1 h2 h3 h4 h5 h6 div p section article main header footer pre ul ol li blockquote img table tr th td".split(
    " ",
  ),
);
const inline: Record<string, Style> = {
  strong: { bold: true },
  b: { bold: true },
  em: { italic: true },
  i: { italic: true },
  u: { underline: true },
  s: { strike: true },
  strike: { strike: true },
  del: { strike: true },
  sub: { script: "sub" },
  sup: { script: "sup" },
  code: { mono: true },
  pre: { mono: true, preserve: true },
  th: { bold: true },
  small: { size: 13 },
};

export function htmlContent(root: HTML.Document) {
  const content = new Content();
  function children(element: HTML.ParentNode): Block[] {
    return element.childNodes.flatMap((node): Block[] => {
      if ("value" in node) return [literal(node.value)];
      if (!("tagName" in node)) return [];
      return convert(node);
    });
  }
  function convert(element: HTML.Element): Block[] {
    const tag = element.tagName;
    const attrs = new Map(element.attrs.map((a) => [a.name, a.value]));
    const key = attrs.get("data-id");
    const declare = (node: Block | null) => {
      if (key !== undefined) content.declare(key, targets.has(tag) ? node : null);
    };
    if (
      element.attrs.some(
        (a) =>
          /^on|^(href|srcset|background|action|poster|srcdoc|formaction)$/i.test(a.name) ||
          (a.name === "src" && tag !== "img"),
      )
    )
      content.warn("Removed a link, resource reference or interactive attribute.");
    if (
      removed.has(tag) ||
      element.namespaceURI !== "http://www.w3.org/1999/xhtml" ||
      (tag === "meta" && attrs.has("http-equiv"))
    ) {
      content.warn("Blocked unsupported element: " + tag.slice(0, 40) + ".");
      declare(null);
      return [];
    }
    if (tag === "title") {
      content.title = element.childNodes.map((n) => ("value" in n ? n.value : "")).join("");
      return [];
    }
    if (tag === "meta") return [];
    if (tag === "head") {
      children(element);
      return [];
    }
    if (tag === "html" || tag === "body") {
      const inner = children(element);
      const style = sourceStyle(attrs, {}, content);
      if (key !== undefined) declare(null);
      return Object.keys(style).length ? [block("flow", inner, style)] : inner;
    }
    const level = /^h[1-6]$/.test(tag) ? Number(tag[1]) : 0;
    const style = sourceStyle(
      attrs,
      level ? heading(level) : Object.hasOwn(inline, tag) ? (inline[tag] ?? {}) : {},
      content,
    );
    if (!convertible.has(tag))
      content.warn("Kept only the contents of unsupported element " + tag.slice(0, 40) + ".");
    if (tag === "img") {
      const node = content.image(attrs.get("src") ?? "", attrs.get("alt") ?? "", style);
      declare(node);
      return [node];
    }
    if (tag === "br") {
      declare(null);
      return [block("break")];
    }
    if (tag === "hr") {
      content.warn("Omitted a horizontal rule.");
      return [];
    }
    if (tag === "col" || tag === "colgroup") {
      declare(null);
      return [];
    }
    if (tag === "td" || tag === "th") {
      if (["rowspan", "colspan"].some((attr) => attrs.has(attr) && attrs.get(attr) !== "1"))
        throw new Error("Split merged table cells before importing this worksheet.");
    }
    const parts = children(element);
    if (["thead", "tbody", "tfoot"].includes(tag)) {
      declare(null);
      for (const item of parts) if (item.kind === "row") item.style = { ...style, ...item.style };
      return parts;
    }
    let node: Block;
    if (tag === "table") {
      const rows = parts.filter((n) => n.kind === "row");
      if (!rows.length) throw new Error("The table has no usable rows.");
      const cols = rows[0]?.children.length;
      if (!cols || rows.some((row) => row.children.length !== cols) || cols > 256)
        throw new Error("Use a rectangular table with at most 256 columns.");
      node = block("table", rows, style);
      const widths: NonNullable<Block["columns"]> = [];
      for (const group of element.childNodes) {
        if (!("tagName" in group) || group.tagName !== "colgroup") continue;
        for (const col of group.childNodes) {
          if (!("tagName" in col) || col.tagName !== "col") continue;
          const properties = new Map(col.attrs.map((a) => [a.name, a.value]));
          const width = sourceStyle(properties, {}, content).width;
          const span = Number(properties.get("span") ?? 1);
          if (!Number.isInteger(span) || span < 1 || widths.length + span > cols)
            throw new Error("Check the table column widths and spans.");
          for (let i = 0; i < span; i++) widths.push(width);
        }
      }
      if (widths.length) node.columns = widths;
      declare(node);
      return [...parts.filter((n) => n.kind === "paragraph"), node];
    }
    if (tag === "tr")
      node = block(
        "row",
        parts.filter((n) => n.kind === "cell"),
        style,
      );
    else if (tag === "td" || tag === "th") node = block("cell", parts, style);
    else if (tag === "ul" || tag === "ol") {
      let start = Number(attrs.get("start") ?? 1);
      if (!Number.isSafeInteger(start)) start = 1;
      for (const item of parts)
        if (item.kind === "item") item.marker = tag === "ul" ? "•" : String(start++) + ".";
      node = block("flow", parts, style);
    } else if (level) {
      node = block("heading", parts, style);
      if (!content.title.trim()) content.title = words(node);
    } else {
      const kind =
        tag === "li"
          ? "item"
          : tag === "blockquote"
            ? "quote"
            : ["p", "pre", "caption"].includes(tag)
              ? "paragraph"
              : targets.has(tag) || tag === "address" || !parts.every(isInline)
                ? "flow"
                : "inline";
      node = block(kind, parts, style);
    }
    declare(node);
    return [node];
  }
  return content.finish(children(root));
}
