import { randomUUID } from "node:crypto";
import { encodeItem, encodePage, type NamedPage } from "../../web/src/storage/document";
import { pack } from "../../web/src/sync/content";
import type { Manifest, Payloads } from "../../web/src/sync/protocol";
import { openControl, openLibrary, provision, transaction, type Db } from "../src/database";
import { storeRevision } from "../src/pages";

export function library(root: string, subject = "A") {
  const control = openControl(root);
  const identity = provision(control, root, "issuer", subject);
  control.close();
  return { ...identity, db: openLibrary(root, identity.owner) };
}

export async function fixture(named: NamedPage, mutation: string = randomUUID()) {
  const payloads: Payloads = [];
  const full = encodePage(named, (item, layer) => {
    payloads.push([layer, encodeItem(item)]);
    return [item.id, mutation] as const;
  });
  const revisions = full.page.background.kind === "document" ? full.page.background.revisions : [];
  const packed = await Promise.all(revisions.map((r) => pack(full.page.id, r, () => randomUUID())));
  const background = packed.map((p) => p.edition);
  const manifest: Manifest = { ...full, page: { ...full.page, background } };
  return { mutation, payloads, manifest, objects: packed.flatMap((p) => p.objects) };
}

export async function seedPage(db: Db, named: NamedPage) {
  const { mutation, payloads, manifest, objects } = await fixture(named);
  const head = {
    id: named.page.id,
    version: randomUUID(),
    generation: 1,
    revision: 1,
    title: named.title,
    sequence: 1,
    editedAt: 1,
    expiresAt: null,
  };
  transaction(db, () => {
    storeRevision(db, head, manifest, mutation, payloads, manifest.page.background);
    for (const { upload, bytes } of objects) {
      db.prepare("INSERT INTO resources VALUES(?,?,?,?,?,?,?,NULL,?)").run(
        upload.id,
        head.id,
        upload.edition,
        upload.kind,
        upload.bytes,
        upload.digest,
        bytes,
        head.id,
      );
    }
  });
  return { head, manifest, objects };
}
