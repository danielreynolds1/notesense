import { fold } from "../../../web/src/repository/fold";
import { noteFragments } from "../fragments";
import { atomic, one, rows, type Store } from "./store";
import { createInfixIndex } from "./schema";
import { check } from "./contract";
import type { StoredItem } from "../../../web/src/storage/document";

export type Fragment = {
  page: string;
  layer: string | null;
  field: "title" | "report" | "note";
  source: string;
  part: number;
  display: string;
  normal: string;
};
export function reportFragments(
  page: string,
  title: string,
  revision: string,
  blocks: readonly string[],
): Fragment[] {
  const result: Fragment[] = [
    { page, layer: null, field: "title", source: "", part: 0, display: title, normal: fold(title) },
  ];
  for (const [part, display] of blocks.entries())
    if (display.trim())
      result.push({
        page,
        layer: null,
        field: "report",
        source: revision,
        part,
        display,
        normal: fold(display),
      });
  return result;
}
export function itemFragments(page: string, layer: string, item: StoredItem): Fragment[] {
  return noteFragments(layer, item).map(({ source, part, text }) => ({
    page,
    layer,
    field: "note",
    source,
    part,
    display: text,
    normal: fold(text),
  }));
}
export async function insertFragments(db: Store, values: Fragment[]) {
  if (!values.length) return;
  await db.query(
    `INSERT INTO fragments SELECT * FROM jsonb_populate_recordset(null::fragments,$1)
   ON CONFLICT(page,field,source,part) DO UPDATE SET display=excluded.display,normal=excluded.normal
   WHERE fragments.display<>excluded.display`,
    [JSON.stringify(values)],
  );
}
export async function reportText(
  db: Store,
  page: string,
  title: string,
  revision: string,
  blocks: readonly string[],
) {
  await db.query("DELETE FROM fragments WHERE page=$1 AND field='report'", [page]);
  await insertFragments(db, reportFragments(page, title, revision, blocks));
}
export const noteText = (db: Store, page: string, layer: string, item: StoredItem) =>
  insertFragments(db, itemFragments(page, layer, item));
export async function checkIndex(db: Store) {
  const index = await one(
    db,
    "SELECT indisvalid AND indisready AS valid FROM pg_index WHERE indexrelid='fragment_infix'::regclass",
  );
  check(index?.valid, "unavailable");
}
export async function rebuildText(db: Store) {
  await atomic(db, async () => {
    // Rebuild GIN in bulk under the same exclusive lock as the projection.
    // A failed rebuild rolls back both the table and its previous index.
    await db.query("TRUNCATE fragments");
    await db.query("DROP INDEX fragment_infix");
    await db.query(
      "DECLARE published CURSOR FOR SELECT p.id,p.title,p.latest,r.blocks FROM pages p JOIN reports r ON r.page=p.id AND r.id=p.latest",
    );
    for (;;) {
      const batch = await rows(db, "FETCH 500 FROM published");
      if (!batch.length) break;
      await insertFragments(
        db,
        batch.flatMap((r) => reportFragments(r.id, r.title, r.latest, r.blocks)),
      );
    }
    await db.query(
      "DECLARE typed CURSOR FOR SELECT i.page,i.layer,i.data FROM items i JOIN layers l ON i.page=l.page AND i.layer=l.id WHERE NOT l.removed AND i.data->>'kind'='text'",
    );
    for (;;) {
      const batch = await rows(db, "FETCH 1000 FROM typed");
      if (!batch.length) break;
      await insertFragments(
        db,
        batch.flatMap((r) => itemFragments(r.page, r.layer, r.data)),
      );
    }
    await db.query(createInfixIndex);
    await db.query("ANALYZE fragments");
    await checkIndex(db);
  });
}
