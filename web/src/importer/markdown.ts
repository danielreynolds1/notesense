import type { Nodes, Root } from "mdast";
import { block, Content, heading, literal, words, type Block } from "./content";

export function markdownContent(root: Root) {
  const content = new Content();
  const references = new Map<string, string>();
  function findDefinitions(node: Nodes) {
    if (node.type === "definition" && !references.has(node.identifier))
      references.set(node.identifier, node.url);
    if ("children" in node) node.children.forEach(findDefinitions);
  }
  findDefinitions(root);

  function children(nodes: readonly Nodes[]): Block[] {
    const output: Block[] = [];
    let pending: Extract<Nodes, { type: "worksheetAnchor" }> | undefined;
    for (const node of nodes) {
      const converted = convert(node);
      if (pending) {
        const immediate = node.position?.start.line === (pending.position?.end.line ?? 0) + 1;
        const allowed = ["heading", "paragraph", "list", "blockquote", "table"].includes(node.type);
        content.declare(pending.value, immediate && allowed ? converted : null);
      }
      pending = node.type === "worksheetAnchor" ? node : undefined;
      if (converted) output.push(converted);
    }
    if (pending) content.declare(pending.value, null);
    return output;
  }
  function convert(node: Nodes): Block | null {
    switch (node.type) {
      case "worksheetAnchor":
      case "definition":
        return null;
      case "text":
        return literal(node.value);
      case "break":
        return block("break");
      case "inlineCode":
        return literal(node.value, { mono: true, preserve: true });
      case "code":
        return block("paragraph", [literal(node.value)], { mono: true, preserve: true });
      case "html":
        content.warn("Raw HTML in Markdown is shown as literal text.");
        return literal(node.value, { preserve: true });
      case "image":
      case "imageReference":
        return content.image(
          node.type === "image" ? node.url : (references.get(node.identifier) ?? ""),
          node.alt ?? "",
        );
      case "link":
      case "linkReference":
        content.warn("Kept link labels without navigation.");
        return block("inline", children(node.children));
      case "strong":
      case "emphasis":
      case "delete":
        return block(
          "inline",
          children(node.children),
          node.type === "strong"
            ? { bold: true }
            : node.type === "emphasis"
              ? { italic: true }
              : { strike: true },
        );
      case "paragraph": {
        const parts = children(node.children);
        if (parts.length === 1 && parts[0]?.kind === "image") return parts[0];
        return block("paragraph", parts);
      }
      case "heading": {
        const title = block("heading", children(node.children), heading(node.depth));
        if (!content.title.trim()) content.title = words(title);
        return title;
      }
      case "blockquote":
        return block("quote", children(node.children));
      case "list": {
        const items = children(node.children);
        items.forEach(
          (item, i) => (item.marker = node.ordered ? String((node.start ?? 1) + i) + "." : "•"),
        );
        return block("flow", items);
      }
      case "listItem":
        return block("item", children(node.children));
      case "table": {
        const rows = children(node.children);
        const count = node.align?.length ?? 0;
        if (!count || count > 256 || count * rows.length > 50_000)
          throw new Error("Reduce the size of the Markdown table.");
        rows.forEach((row, i) => {
          if (row.children.length > count)
            throw new Error("Check the number of columns in the Markdown table.");
          while (row.children.length < count) row.children.push(block("cell"));
          row.children.forEach((cell, column) => {
            cell.style.bold = i === 0;
            cell.style.align = node.align?.[column] ?? "left";
          });
        });
        return block("table", rows);
      }
      case "tableRow":
        return block("row", children(node.children));
      case "tableCell":
        return block("cell", children(node.children));
      default:
        content.warn("Omitted an unsupported Markdown block.");
        return null;
    }
  }
  return content.finish(children(root.children));
}
