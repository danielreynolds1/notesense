import type { DocumentRevision } from "../model/background";
import { decodeItem, decodePage, type NamedPage } from "../storage/document";
import { valid } from "../storage/validation";
import type { Edition, Manifest, ObjectRef, Payloads, Upload } from "./protocol";

export type PartSource = { upload: Upload; bytes: Uint8Array };

export async function checksum(bytes: Uint8Array) {
  const data =
    bytes.buffer instanceof ArrayBuffer
      ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength)
      : bytes.slice();
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function pack(page: string, revision: DocumentRevision, nextId: () => string) {
  const objects: PartSource[] = [];
  async function add(kind: Upload["kind"], bytes: Uint8Array) {
    const file = { id: nextId(), bytes: bytes.length, digest: await checksum(bytes) };
    objects.push({ upload: { ...file, page, edition: revision.id, kind }, bytes });
    return file;
  }
  const { name, format, bytes } = revision.source;
  const edition: Edition = {
    id: revision.id,
    warnings: revision.warnings,
    source: { name, format, file: await add("source", bytes) },
    layout: await add("layout", new TextEncoder().encode(JSON.stringify(revision.layout))),
    assets: await Promise.all(
      revision.assets.map(async ({ id, width, height, bytes }) => ({
        id,
        width,
        height,
        file: await add("image", bytes),
      })),
    ),
  };
  return { edition, objects };
}

export function files(edition: Edition): [Upload["kind"], ObjectRef][] {
  return [
    ["source", edition.source.file],
    ["layout", edition.layout],
    ...edition.assets.map((a): ["image", ObjectRef] => ["image", a.file]),
  ];
}

export function unpack(edition: Edition, read: (file: ObjectRef) => Uint8Array): DocumentRevision {
  const { id, warnings, source } = edition;
  return {
    id,
    warnings,
    source: { name: source.name, format: source.format, bytes: read(source.file) },
    layout: JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(read(edition.layout))),
    assets: edition.assets.map(({ id, width, height, file }) => ({
      id,
      width,
      height,
      bytes: read(file),
    })),
  };
}

export function materialise(
  manifest: Manifest,
  items: Payloads,
  revisions: readonly DocumentRevision[],
): NamedPage {
  const payloads = new Map(items.map(([layer, item]) => [JSON.stringify([layer, item.id]), item]));
  valid(payloads.size === items.length && revisions.length === manifest.page.background.length);
  valid(revisions.every((r, i) => r.id === manifest.page.background[i]?.id));
  const background = revisions.length ? { kind: "document", revisions } : { kind: "white" };
  const result = decodePage(
    { ...manifest, page: { ...manifest.page, background } },
    (ref, layer) => {
      valid(Array.isArray(ref) && ref.length === 2);
      const key = JSON.stringify([layer, ref[0]]);
      const item = decodeItem(payloads.get(key));
      payloads.delete(key);
      return item;
    },
  );
  valid(!payloads.size);
  return result;
}
