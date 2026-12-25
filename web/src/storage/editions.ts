import type { Background, DocumentRevision } from "../model/background";
import { requireCurrent } from "./catalogue";
import { request, type Tables } from "./database";
import { collection, fields, identifier, record, supported, valid } from "./validation";

export type Manifest = { kind: "white" } | { kind: "document"; revisions: readonly string[] };
export const editions = (background: Background) =>
  background.kind === "document" ? background.revisions : [];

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
  if (raw.formatVersion !== 2) return document;
  const page = record(raw.page);
  const background = fields(page.background, ["kind", "revisions"]);
  supported(background.kind === "document");
  const ids = uniqueIds(background.revisions);
  valid(ids.length);
  const revisions = await Promise.all(
    ids.map(async (id, ordinal) => {
      const stored = await request(table("backgrounds").get([pageId, id]));
      const row = fields(stored, ["pageId", "ordinal", "edition", "images"]);
      const edition = fields(row.edition, ["id", "source", "layout", "warnings"]);
      valid(row.pageId === pageId && row.ordinal === ordinal && edition.id === id);
      const assets = await Promise.all(
        uniqueIds(row.images).map(async (asset) => {
          const value = await request(table("images").get([pageId, id, asset]));
          const recordValue = fields(value, ["pageId", "revisionId", "image"]);
          valid(
            recordValue.pageId === pageId &&
              recordValue.revisionId === id &&
              record(recordValue.image).id === asset,
          );
          return recordValue.image;
        }),
      );
      return { ...edition, assets };
    }),
  );
  return { ...raw, page: { ...page, background: { kind: "document", revisions } } };
}
