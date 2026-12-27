import type { Background, DocumentRevision } from "../model/background";
import { readRevision } from "./background";
import { requireCurrent } from "./catalogue";
import { request, type Tables } from "./database";
import { collection, fields, identifier, record, supported, valid } from "./validation";

export type Manifest = { kind: "white" } | { kind: "document"; revisions: readonly string[] };
export function editions(background: Background) {
  if (background.kind === "white") return [];
  const revisions = background.revisions;
  valid(revisions.every((r): r is DocumentRevision => "bytes" in r.source));
  return revisions;
}

// A normal save can append revisions but cannot replace a published record,
// even with different content bearing the same ID.
export function publishedPrefix(background: Background, previous?: Background) {
  if (!previous) return [];
  requireCurrent(previous.kind === background.kind);
  const saved = editions(previous);
  const current = editions(background);
  requireCurrent(saved.every((r, i) => current[i] === r));
  return saved;
}

export function manifest(background: Background): Manifest {
  return background.kind === "white"
    ? background
    : { kind: "document", revisions: background.revisions.map((r) => r.id) };
}

export function publish(
  table: Tables,
  pageId: string,
  revisions: readonly DocumentRevision[],
  start: number,
) {
  for (let ordinal = start; ordinal < revisions.length; ordinal++) {
    const { assets, ...edition } = revisions[ordinal]!;
    const key = [pageId, edition.id];
    table("backgrounds").add(
      { pageId, ordinal, edition, images: assets.map((image) => image.id) },
      key,
    );
    for (const image of assets)
      table("images").add({ pageId, revisionId: edition.id, image }, [...key, image.id]);
  }
}

function uniqueIds(value: unknown) {
  const list = collection(value).map(identifier);
  valid(new Set(list).size === list.length);
  return list;
}

// Resolve only page-owned records for the requested save. All requests share
// the transaction that read the selected head and the item payloads.
export async function readEditions(table: Tables, pageId: string, document: unknown) {
  const raw = record(document);
  const missing = new Set<string>();
  if (raw.formatVersion !== 2) return { document, missing, recovery: undefined, verified: [] };
  const page = record(raw.page);
  const background = fields(page.background, ["kind", "revisions"]);
  supported(background.kind === "document");
  const ids = uniqueIds(background.revisions);
  valid(ids.length);
  const gaps = new Set<number>();
  const revisions = await Promise.all(
    ids.map(async (id, ordinal) => {
      const stored = await request(table("backgrounds").get([pageId, id]));
      if (stored === undefined) {
        missing.add(id);
        return;
      }
      const row = fields(stored, ["pageId", "ordinal", "edition", "images"]);
      const edition = fields(row.edition, ["id", "source", "warnings"], ["layout"]);
      valid(row.pageId === pageId && row.ordinal === ordinal && edition.id === id);
      const images = uniqueIds(row.images);
      const assets = await Promise.all(
        images.map(async (asset) => {
          const value = await request(table("images").get([pageId, id, asset]));
          if (value === undefined) return;
          const recordValue = fields(value, ["pageId", "revisionId", "image"]);
          valid(
            recordValue.pageId === pageId &&
              recordValue.revisionId === id &&
              record(recordValue.image).id === asset,
          );
          return recordValue.image;
        }),
      );
      const revision = readRevision(edition, images, assets);
      if (!revision) missing.add(id);
      else if (revision.assets.length !== images.length) gaps.add(ordinal + 1);
      return revision;
    }),
  );
  const recovery = missing.size
    ? "A layout is unavailable. Showing saved note positions. Background and alignment cannot be verified."
    : gaps.size
      ? "Diagram unavailable in revision " +
        [...gaps].sort((a, b) => a - b).join(", ") +
        ". Its space is reserved."
      : undefined;
  const verified = revisions.filter((r) => r !== undefined);
  return {
    document: {
      ...raw,
      page: { ...page, background: { kind: "document", revisions: verified } },
    },
    verified,
    recovery,
    missing,
  };
}
