import { createHash } from "node:crypto";
import { chunkBytes, ServiceError, type Progress, type Upload } from "../../web/src/sync/protocol";
import { maxImageBytes } from "../../web/src/model/illustration";
import { ensure, token } from "./contract";
import { transaction, type Db } from "./database";

const limit = { source: 16 << 20, layout: 128 << 20, image: maxImageBytes };
export const stagingMs = 24 * 60 * 60 * 1000;
export const sha256 = (bytes: string | Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

export function validateUpload(upload: Upload) {
  const { id, page, edition, bytes, digest, kind } = upload;
  token(id);
  token(page);
  token(edition);
  ensure(Object.hasOwn(limit, kind) && typeof digest === "string" && /^[0-9a-f]{64}$/.test(digest));
  ensure(Number.isSafeInteger(bytes) && bytes > 0);
  ensure(bytes <= limit[kind], "quota");
}

export function progress(db: Db, id: string, page: string, edition: string, now: number): Progress {
  const row = db
    .prepare(
      "SELECT contents IS NOT NULL AS complete FROM resources WHERE id=? AND page=? AND edition=? AND expires>?",
    )
    .get(id, page, edition, now);
  ensure(row, "missing");
  return {
    complete: !!row.complete,
    parts: db
      .prepare("SELECT part FROM parts WHERE upload=? ORDER BY part")
      .all(id)
      .map((r) => Number(r.part)),
  };
}

export function collectStaging(db: Db, now: number) {
  db.prepare("DELETE FROM resources WHERE expires<=?").run(now);
}

// The owner worker serialises these brief writes. Assembling and hashing the
// final object takes place outside the transaction that exposes a page.
export function stage(
  db: Db,
  upload: Upload,
  part: number,
  body: Uint8Array,
  now: number,
  quota = 512 * 1024 * 1024,
): Progress {
  validateUpload(upload);
  const { id, page, edition, kind, digest, bytes } = upload;
  const offset = part * chunkBytes;
  ensure(
    Number.isSafeInteger(part) &&
      part >= 0 &&
      offset < bytes &&
      body.length === Math.min(chunkBytes, bytes - offset),
  );
  ensure(!db.prepare("SELECT 1 FROM retired WHERE id=?").get(page), "retired");
  collectStaging(db, now);
  const complete = transaction(db, () => {
    const old = db
      .prepare(
        "SELECT page,edition,kind,bytes,digest,expires,contents IS NOT NULL AS verified FROM resources WHERE id=?",
      )
      .get(id);
    if (old) {
      ensure(old.page === page && old.edition === edition && old.expires !== null, "missing");
      ensure(old.kind === kind && old.bytes === bytes && old.digest === digest, "replay");
      if (old.verified) {
        const stored = db
          .prepare("SELECT substr(contents,?,?) AS value FROM resources WHERE id=?")
          .get(offset + 1, body.length, id)!;
        ensure(Buffer.from(body).equals(stored.value as Uint8Array), "replay");
        return true;
      }
    } else {
      const reserved = db
        .prepare(
          "SELECT coalesce(sum(bytes),0) AS used,count(*) AS count FROM resources WHERE expires IS NOT NULL",
        )
        .get()!;
      ensure(Number(reserved.used) + bytes <= quota && Number(reserved.count) < 50_000, "quota");
      db.prepare(
        "INSERT INTO resources(id,page,edition,kind,bytes,digest,expires) VALUES(?,?,?,?,?,?,?)",
      ).run(id, page, edition, kind, bytes, digest, now + stagingMs);
    }
    const existing = db.prepare("SELECT data FROM parts WHERE upload=? AND part=?").get(id, part);
    if (existing) ensure(Buffer.from(body).equals(existing.data as Uint8Array), "replay");
    else db.prepare("INSERT INTO parts VALUES(?,?,?)").run(id, part, body);
    return false;
  });
  if (complete) return { complete: true, parts: [] };
  const state = progress(db, id, page, edition, now);
  if (state.parts.length < Math.ceil(bytes / chunkBytes)) return state;
  const chunks = db.prepare("SELECT data FROM parts WHERE upload=? ORDER BY part").all(id);
  const content = Buffer.concat(chunks.map((row) => row.data as Uint8Array));
  if (content.length !== bytes || sha256(content) !== digest) {
    db.prepare("DELETE FROM resources WHERE id=? AND published IS NULL").run(id);
    throw new ServiceError("invalid");
  }
  transaction(db, () => {
    ensure(
      db
        .prepare("UPDATE resources SET contents=? WHERE id=? AND expires>? AND digest=?")
        .run(content, id, now, digest).changes,
      "incomplete",
    );
    db.prepare("DELETE FROM parts WHERE upload=?").run(id);
  });
  return { complete: true, parts: [] };
}
