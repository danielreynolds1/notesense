import type { Background, DocumentRevision } from "../model/background";
import { regions } from "../model/placement";
import { decodeBackground, decodeBinding, validatePlacement } from "./background";
import { createStroke, type Stroke } from "../model/ink";
import { validateLayerName } from "../model/layerNames";
import type { NoteItem, NoteLayer, Page } from "../model/page";
import { createTextBox, type TextBox } from "../model/text";
import { readDocument, textDocument, textSchema } from "./textSchema";
import {
  collection,
  DocumentError,
  fields,
  finite,
  identifier,
  record,
  supported,
  valid,
  version,
} from "./validation";

export type NamedPage = Readonly<{ title: string; page: Page }>;
export type StoredItem = Omit<Stroke, "bounds"> | TextBox;
export type PageDocument<T = StoredItem, B = Background> = Readonly<{
  formatVersion: 1 | 2;
  title: string;
  page: Readonly<{
    id: string;
    background: B;
    layers: readonly (Omit<NoteLayer, "items"> & { items: readonly T[] })[];
  }>;
}>;

export function encodeItem(item: NoteItem): StoredItem {
  if (item.kind === "text") return item;
  const { kind, id, brush, points } = item;
  return { kind, id, brush, points, ...(item.binding && { binding: item.binding }) };
}

// The same envelope describes a full document and a revision with payload references.
export function encodePage<T>(
  { title, page }: NamedPage,
  encode: (item: NoteItem, layerId: string) => T,
): PageDocument<T> {
  valid(!page.reader && page.layers.every((layer) => !layer.by));
  return {
    formatVersion: page.background.kind === "white" ? 1 : 2,
    title,
    page: {
      id: page.id,
      background: page.background,
      layers: page.layers.map(({ id, name, visible, locked, items }) => ({
        id,
        name,
        visible,
        locked,
        items: items.map((item) => encode(item, id)),
      })),
    },
  };
}

// Schema conversion can silently drop unknown fields. Inspect the raw tree first.
function checkText(value: unknown, mark = false) {
  const { type } = record(value);
  valid(typeof type === "string");
  const types = mark ? textSchema.marks : textSchema.nodes;
  supported(Object.hasOwn(types, type));
  const attributes = Object.keys(types[type]?.spec.attrs ?? {});
  const required = ["type", ...(attributes.length ? ["attrs"] : [])];
  const optional = mark
    ? []
    : type === "text"
      ? ["text", "marks"]
      : type === "hard_break"
        ? ["marks"]
        : ["content"];
  const node = fields(value, required, optional);
  if (attributes.length) fields(node.attrs, attributes);
  if (node.content !== undefined) for (const child of collection(node.content)) checkText(child);
  if (node.marks !== undefined) for (const style of collection(node.marks)) checkText(style, true);
}

function readBox(value: unknown, id: string) {
  version(record(value).version);
  const box = fields(value, ["kind", "version", "id", "bounds", "doc"]);
  const raw = fields(box.bounds, ["left", "top", "right", "bottom"]);
  const bounds = {
    left: finite(raw.left),
    top: finite(raw.top),
    right: finite(raw.right),
    bottom: finite(raw.bottom),
  };
  valid(Number.isFinite(bounds.right - bounds.left) && Number.isFinite(bounds.bottom - bounds.top));
  try {
    checkText(box.doc);
    const doc = textDocument(readDocument(box.doc));
    valid(doc);
    return createTextBox(id, bounds, doc);
  } catch (error) {
    if (error instanceof DocumentError) throw error;
    throw new DocumentError("damaged");
  }
}

function point(value: unknown) {
  const p = fields(value, ["x", "y"]);
  return { x: finite(p.x), y: finite(p.y) };
}

export function decodeItem(value: unknown): NoteItem {
  const item = record(value);
  if (!Object.hasOwn(item, "binding")) return decodeGeometry(item);
  const { binding, ...geometry } = item;
  return { ...decodeGeometry(geometry), binding: decodeBinding(binding) };
}

function decodeGeometry(item: Record<string, unknown>): NoteItem {
  const id = identifier(item.id);
  if (item.kind === "text") return readBox(item, id);
  valid(typeof item.kind === "string");
  supported(item.kind === "stroke");
  fields(item, ["id", "kind", "brush", "points"]);
  const { tool, colour, width, opacity } = fields(item.brush, [
    "tool",
    "colour",
    "width",
    "opacity",
  ]);
  supported(tool === "pen" || tool === "highlighter");
  // Keep SVG paints to literal colours. Brush values must never resolve external resources.
  valid(
    typeof colour === "string" &&
      /^(?:#[a-f\d]{6}|black|silver|gray|white|maroon|red|purple|fuchsia|green|lime|olive|yellow|navy|blue|teal|aqua)$/i.test(
        colour,
      ),
  );
  const w = finite(width),
    alpha = finite(opacity);
  valid(w > 0 && alpha > 0 && alpha <= 1);
  const points = collection(item.points);
  valid(points.length);
  const stroke = createStroke(id, { tool, colour, width: w, opacity: alpha }, [
    point(points[0]),
    ...points.slice(1).map(point),
  ]);
  valid(Object.values(stroke.bounds).every(Number.isFinite));
  return stroke;
}

export function decodePage(
  value: unknown,
  resolve: (value: unknown, layerId: string) => NoteItem = decodeItem,
  verified: readonly DocumentRevision[] = [],
  missing?: ReadonlySet<string>,
): NamedPage {
  const format = finite(record(value).formatVersion);
  valid(Number.isSafeInteger(format) && format > 0);
  supported(format === 1 || format === 2);
  const envelope = fields(value, ["formatVersion", "title", "page"]);
  const title = identifier(envelope.title);
  const source = fields(envelope.page, ["id", "background", "layers"]);
  const id = identifier(source.id);
  const background = decodeBackground(source.background, format, verified, missing);
  const editions = new Map(
    background.kind === "document" ? background.revisions.map((r) => [r.id, r]) : [],
  );
  const layers: NoteLayer[] = [];
  for (const raw of collection(source.layers)) {
    const row = fields(raw, ["id", "name", "visible", "locked", "items"]);
    const layerId = identifier(row.id);
    const name = identifier(row.name);
    valid(
      !layers.some((layer) => layer.id === layerId) &&
        validateLayerName(layers, layerId, name).valid,
    );
    const { visible, locked } = row;
    valid(typeof visible === "boolean" && typeof locked === "boolean");
    const items: NoteItem[] = [];
    const seen = new Set<string>();
    for (const ref of collection(row.items)) {
      const item = resolve(ref, layerId);
      if (item.binding) {
        supported(format === 2);
        const reference = editions.get(item.binding.reference);
        if (reference) {
          const region = regions(reference).get(item.binding.key);
          valid(region);
          validatePlacement(item, region);
        } else valid(missing?.has(item.binding.reference));
      }
      valid(!seen.has(item.id));
      seen.add(item.id);
      items.push(item);
    }
    layers.push({ id: layerId, name, visible, locked, items });
  }
  valid(layers.length);
  // A lost reference layout makes cross-edition placement unverifiable.
  // The protected view uses the independently validated stored coordinates.
  return {
    title,
    page: { id, background: missing?.size ? { kind: "white" } : background, layers },
  };
}
