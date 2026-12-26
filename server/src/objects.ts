import { files, unpack } from "../../web/src/sync/content";
import type { Edition, Upload } from "../../web/src/sync/protocol";
import { collection, fields } from "../../web/src/storage/validation";
import { validateRevision } from "../../web/src/storage/background";
import { ensure, token, validate } from "./contract";
import type { Db } from "./database";
import { sha256, validateUpload } from "./uploads";

function descriptor(edition: Edition, page: string) {
  fields(edition, ["id", "warnings", "source", "layout", "assets"]);
  fields(edition.source, ["name", "format", "file"]);
  for (const asset of collection(edition.assets)) fields(asset, ["id", "width", "height", "file"]);
  return files(edition).map(([kind, file]) => {
    fields(file, ["id", "digest", "bytes"]);
    const upload = { ...file, page, edition: token(edition.id), kind };
    validateUpload(upload);
    return upload;
  });
}

// Load one edition at a time outside the publication transaction. Published
// recovery reads and staged references have disjoint eligibility conditions.
export function verifyEdition(db: Db, page: string, edition: Edition, now: number | null) {
  return validate(() => {
    const uploads = descriptor(edition, page);
    const data = new Map<string, Uint8Array>();
    for (const file of uploads) {
      ensure(!data.has(file.id));
      const row = db
        .prepare(
          `SELECT contents FROM resources WHERE id=? AND page=? AND edition=? AND kind=? AND bytes=? AND digest=?
       AND ` + (now === null ? "published IS NOT NULL" : "expires>?"),
        )
        .get(
          file.id,
          page,
          file.edition,
          file.kind,
          file.bytes,
          file.digest,
          ...(now === null ? [] : [now]),
        );
      ensure(row?.contents instanceof Uint8Array, "incomplete");
      ensure(row.contents.length === file.bytes && sha256(row.contents) === file.digest);
      data.set(file.id, row.contents);
    }
    const revision = unpack(edition, (ref) => data.get(ref.id)!);
    validateRevision(revision);
    new TextDecoder("utf-8", { fatal: true }).decode(revision.source.bytes);
    return { revision, uploads };
  });
}

export function pin(db: Db, uploads: Upload[], now: number) {
  ensure(db.isTransaction);
  const update = db.prepare(`UPDATE resources SET published=page, expires=NULL WHERE
    id=? AND page=? AND edition=? AND kind=? AND digest=? AND bytes=? AND expires>? AND contents IS NOT NULL`);
  for (const f of uploads)
    ensure(
      update.run(f.id, f.page, f.edition, f.kind, f.digest, f.bytes, now).changes === 1,
      "incomplete",
    );
}
