import { isDeepStrictEqual } from "node:util";
import type { FileRef, Revision } from "../../../web/src/repository/protocol";
import type { Region } from "../../../web/src/model/background";
import { validatePlacement, validateRevision } from "../../../web/src/storage/background";
import { decodeItem } from "../../../web/src/storage/document";
import { extract } from "../extract";
import { digest, one, rows, type Store } from "./store";
import { check } from "./contract";

export async function verifyData(db: Store) {
  // A valid repository has no mismatches. Asking for the first one with
  // LIMIT 1 can make PostgreSQL rescan every report for each page.
  const revisions = await one(
    db,
    `SELECT count(*)=0 AS valid FROM (
       SELECT p.id FROM pages p JOIN reports r ON r.page=p.id GROUP BY p.id
       HAVING min(r.ordinal)<>1 OR max(r.ordinal)<>count(*)
         OR max(r.ordinal) FILTER (WHERE r.id=p.latest) IS DISTINCT FROM max(r.ordinal)
     ) AS invalid`,
  );
  check(revisions?.valid, "unavailable");
  const order = await one(
    db,
    `SELECT page FROM items GROUP BY page,layer
    HAVING count(DISTINCT position)<>count(*) OR max(position)<>count(*)-1 LIMIT 1`,
  );
  check(!order, "unavailable");
  const verified = new Set<string>();
  const pages = await rows<{ page: string; id: string }>(
    db,
    "SELECT page,id FROM reports ORDER BY page,ordinal",
  );
  for (const { page, id } of pages) {
    const report = await one(db, "SELECT * FROM reports WHERE page=$1 AND id=$2", page, id);
    check(report && digest(report.source) === report.digest, "unavailable");
    const descriptor = report.descriptor as Revision;
    check(descriptor.id === id && descriptor.ordinal === report.ordinal, "unavailable");
    const resources = await rows(
      db,
      "SELECT id,bytes,digest FROM resources WHERE page=$1 AND revision=$2",
      page,
      id,
    );
    check(resources.length === descriptor.images.length + 1, "unavailable");
    const bytes = (ref: FileRef): Buffer => {
      const stored = resources.find((r) => r.id === ref.id);
      check(
        stored &&
          stored.bytes.length === ref.bytes &&
          stored.digest === ref.digest &&
          digest(stored.bytes) === ref.digest,
        "unavailable",
      );
      return stored.bytes;
    };
    const layout = JSON.parse(bytes(descriptor.layout).toString("utf8"));
    const assets = descriptor.images.map((ref) => ({
      id: ref.id,
      bytes: bytes(ref),
      width: ref.width,
      height: ref.height,
    }));
    check(isDeepStrictEqual(layout.regions, report.regions), "unavailable");
    const source = { format: report.format, name: "original", bytes: report.source };
    const revision = { id, layout, assets, source, warnings: [] };
    validateRevision(revision);
    const signature = digest(
      JSON.stringify([report.digest, report.format, descriptor.layout.digest, report.blocks]),
    );
    if (!verified.has(signature)) {
      check(isDeepStrictEqual(await extract(revision), report.blocks), "unavailable");
      verified.add(signature);
    }
  }
  await db.query("BEGIN READ ONLY");
  try {
    await db.query(`DECLARE notes CURSOR FOR SELECT i.data,r.regions FROM items i LEFT JOIN reports r
     ON r.page=i.page AND r.id=i.data#>>'{binding,reference}'`);
    for (;;) {
      const items = await rows(db, "FETCH 256 FROM notes");
      if (!items.length) break;
      for (const row of items) {
        const item = decodeItem(row.data);
        if (item.binding) {
          const region = (row.regions as Region[] | null)?.find((r) => r.key === item.binding!.key);
          check(region, "unavailable");
          validatePlacement(item, region.bounds);
        }
      }
    }
  } finally {
    await db.query("ROLLBACK");
  }
}
