import { fold } from "../../../web/src/sync/fold";
import { noteFragments } from "../fragments";
import type { Store } from "./store";
import type { StoredItem } from "../../../web/src/storage/document";

export function reportText(
  db: Store,
  page: string,
  title: string,
  revision: string,
  blocks: readonly string[],
) {
  db.prepare("DELETE FROM fragments WHERE page=? AND field IN ('title','report')").run(page);
  const insert = db.prepare(
    "INSERT INTO fragments(page,field,source,part,display,normal) VALUES(?,?,?,?,?,?)",
  );
  insert.run(page, "title", "", 0, title, fold(title));
  for (const [i, block] of blocks.entries())
    if (block.trim()) insert.run(page, "report", revision, i, block, fold(block));
}
export function noteText(db: Store, page: string, layer: string, item: StoredItem) {
  const insert = db.prepare(
    "INSERT INTO fragments(page,layer,field,source,part,display,normal) VALUES(?,?,'note',?,?,?,?)",
  );
  for (const { source, part, text } of noteFragments(layer, item))
    insert.run(page, layer, source, part, text, fold(text));
}
