import type {
  Attachment,
  Background,
  DocumentRevision,
  Layout,
  Illustration,
} from "../model/background";
import type { Bounds } from "../model/geometry";
import type { NoteItem } from "../model/page";
import { relativeCentre } from "../model/placement";
import {
  maxImageBytes,
  pngSize,
  totalPixels,
  withinImageLimits,
  validPngChunks,
} from "../model/illustration";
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

function bytes(value: unknown, limit: number): asserts value is Uint8Array {
  valid(value instanceof Uint8Array && value.length > 0 && value.length <= limit);
}

export function anchorKey(value: unknown) {
  valid(typeof value === "string" && value.length <= 256 && value.trim());
  return value;
}

export function decodeBinding(value: unknown): Attachment {
  const raw = fields(value, ["key", "reference"]);
  return { key: anchorKey(raw.key), reference: identifier(raw.reference) };
}

function string(value: unknown, max: number) {
  valid(typeof value === "string" && value.length <= max);
}
function colour(value: unknown) {
  valid(typeof value === "string" && /^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(value));
}
function coordinate(value: unknown) {
  const number = finite(value);
  valid(Math.abs(number) <= 5_001_000);
  return number;
}
function bounds(value: unknown, outer?: Bounds, allowEmpty = false): Bounds {
  const raw = fields(value, ["left", "right", "top", "bottom"]);
  const left = coordinate(raw.left),
    right = coordinate(raw.right),
    top = coordinate(raw.top),
    bottom = coordinate(raw.bottom);
  valid((allowEmpty ? right >= left : right > left) && bottom > top);
  if (outer)
    valid(left >= outer.left && top >= outer.top && right <= outer.right && bottom <= outer.bottom);
  return { left, right, top, bottom };
}

function validateImage(value: unknown): asserts value is Illustration {
  const image = fields(value, ["id", "width", "height", "bytes"]);
  identifier(image.id);
  bytes(image.bytes, maxImageBytes);
  const size = pngSize(image.bytes);
  valid(
    size && withinImageLimits(size) && size.width === image.width && size.height === image.height,
  );
  valid(validPngChunks(image.bytes));
}

function checkOutlines(value: unknown) {
  const paths = collection(value);
  valid(paths.length <= 200_000);
  let commands = 0;
  for (const path of paths)
    for (const entry of collection(path)) {
      valid(++commands <= 500_000);
      const [op, ...points] = collection(entry);
      supported(op === "Z" || op === "M" || op === "L" || op === "Q" || op === "C");
      valid(points.length === (op === "Z" ? 0 : op === "Q" ? 4 : op === "C" ? 6 : 2));
      for (const n of points) valid(Math.abs(finite(n)) <= 16);
    }
  return paths.length;
}

const maxWidth = 16_384 + 2 * 32;
const maxHeight = 5_000_000;

// A note can sit beyond the report. Check its actual fractions once against
// the largest possible target, including revisions appended in the future.
export function validatePlacement(item: NoteItem, from: Bounds) {
  const { x, y, u, v } = relativeCentre(item, from);
  valid(Number.isFinite(Math.abs(u) * maxWidth + Math.abs(x)));
  valid(Number.isFinite(Math.abs(v) * maxHeight + Math.abs(y)));
}

function validateLayout(value: unknown, images: Set<string>): asserts value is Layout {
  version(record(value).version);
  const layout = fields(value, ["version", "bounds", "drawings", "outlines", "regions"]);
  const area = bounds(layout.bounds);
  valid(
    area.top === 0 &&
      area.left === -area.right &&
      Number.isFinite(maxWidth / area.right) &&
      area.right <= maxWidth / 2 &&
      area.bottom <= maxHeight,
  );
  const outlines = checkOutlines(layout.outlines);
  const keys = new Set<string>();
  for (const region of collection(layout.regions)) {
    const raw = fields(region, ["key", "bounds"]);
    const key = anchorKey(raw.key);
    valid(!keys.has(key) && keys.size < 50_000);
    keys.add(key);
    const box = bounds(raw.bounds, area);
    // A corrupt, subnormal extent can be positive but unusable even for
    // coordinates inside the report. Recover the notes without this layout.
    valid(Number.isFinite((maxWidth / (box.right - box.left)) * maxWidth));
    valid(Number.isFinite((maxHeight / (box.bottom - box.top)) * maxHeight));
  }
  const drawings = collection(layout.drawings);
  valid(drawings.length > 0 && drawings.length <= 400_000);
  let count = 0,
    characters = 0;
  const used = new Set<string>();
  for (const entry of drawings) {
    const d = record(entry);
    const { kind } = d;
    supported(kind === "rect" || kind === "run" || kind === "image");
    const rect = bounds(d.bounds, area, kind === "run");
    if (kind === "image") {
      fields(d, ["kind", "bounds", "asset", "alt"]);
      string(d.alt, 1024);
      if (d.asset !== null) {
        const id = identifier(d.asset);
        valid(images.has(id));
        used.add(id);
      }
    } else if (kind === "rect") {
      fields(d, ["kind", "bounds", "colour"]);
      colour(d.colour);
    } else {
      fields(d, ["kind", "bounds", "text", "colour", "size", "glyphs"]);
      colour(d.colour);
      const size = finite(d.size);
      valid(size > 0 && size <= 144);
      string(d.text, 200_000);
      characters += (d.text as string).length;
      valid(characters <= 1_000_000);
      for (const point of collection(d.glyphs)) {
        const tuple = collection(point);
        valid(tuple.length === 3 && ++count <= 200_000);
        const index = finite(tuple[0]);
        valid(Number.isInteger(index) && index >= 0 && index < outlines);
        const x = coordinate(tuple[1]),
          y = coordinate(tuple[2]);
        valid(
          x >= rect.left - size * 2 &&
            x <= rect.right + size * 2 &&
            y >= rect.top - size * 2 &&
            y <= rect.bottom + size * 2,
        );
      }
    }
  }
  valid(used.size === images.size);
}

export function validateRevision(value: unknown): asserts value is DocumentRevision {
  const r = fields(value, ["id", "source", "warnings", "layout", "assets"]);
  identifier(r.id);
  const source = fields(r.source, ["name", "format", "bytes"]);
  supported(source.format === "html" || source.format === "markdown");
  string(source.name, 1024);
  bytes(source.bytes, 16 * 1024 * 1024);
  const notices = collection(r.warnings);
  valid(notices.length <= 101);
  for (const message of notices) string(message, 1024);
  validateDisplay(r.layout, r.assets);
}

export function validateDisplay(layout: unknown, assets: unknown): asserts layout is Layout {
  const ids = new Set<string>();
  let pixels = 0;
  for (const image of collection(assets)) {
    validateImage(image);
    pixels += image.width * image.height;
    valid(!ids.has(image.id) && pixels <= totalPixels);
    ids.add(image.id);
  }
  validateLayout(layout, ids);
}

function damaged(error: unknown) {
  if (!(error instanceof DocumentError && error.reason === "damaged")) throw error;
}

// Validate the normal path once. Only for known damaged data, distinguish
// loss of the layout from a gap in an otherwise intact drawing list.
export function readRevision(
  edition: Record<string, unknown>,
  images: readonly string[],
  assets: readonly unknown[],
): DocumentRevision | undefined {
  const complete = { ...edition, assets };
  try {
    validateRevision(complete);
    return complete;
  } catch (error) {
    damaged(error);
  }
  const { layout } = edition;
  try {
    validateLayout(layout, new Set(images));
  } catch (error) {
    damaged(error);
    return;
  }
  const available = assets.filter((asset): asset is Illustration => {
    try {
      validateImage(asset);
      return true;
    } catch (error) {
      damaged(error);
      return false;
    }
  });
  const retained = new Set(available.map((asset) => asset.id));
  const drawings = layout.drawings.map((d) =>
    d.kind === "image" && d.asset && !retained.has(d.asset) ? { ...d, asset: null } : d,
  );
  const recovered = { ...edition, layout: { ...layout, drawings }, assets: available };
  validateRevision(recovered);
  return recovered;
}

export function decodeBackground(
  value: unknown,
  format: number,
  verified: readonly DocumentRevision[] = [],
  missing?: ReadonlySet<string>,
): Background {
  const raw = record(value);
  if (format === 1) {
    supported(raw.kind === "white");
    fields(raw, ["kind"]);
    return { kind: "white" };
  }
  supported(raw.kind === "document");
  fields(raw, ["kind", "revisions"]);
  const revisions: DocumentRevision[] = [];
  const ids = new Set<string>();
  for (const value of collection(raw.revisions)) {
    // Reuse only validated payloads or the prefix from an acknowledged save.
    if (verified[revisions.length] !== value) validateRevision(value);
    const id = identifier(record(value).id);
    valid(!ids.has(id));
    ids.add(id);
    revisions.push(value as DocumentRevision);
  }
  valid(revisions.length || missing?.size);
  return { kind: "document", revisions };
}
