import { fold } from "../../../web/src/sync/fold";
import { noteFragments } from "../fragments";
import { atomic, type Store } from "./store";
import type { StoredItem } from "../../../web/src/storage/document";

export function reportText(
  db: Store,
  page: string,
  title: string,
  revision: string,
  blocks: readonly string[],
) {
  db.prepare("DELETE FROM fragments WHERE page=? AND field='report'").run(page);
  const insert = db.prepare(
    "INSERT INTO fragments(page,field,source,part,display,normal) VALUES(?,?,?,?,?,?)",
  );
  db.prepare(`INSERT INTO fragments(page,field,source,part,display,normal) VALUES(?,'title','',0,?,?)
    ON CONFLICT(page,field,source,part) DO UPDATE SET display=excluded.display,normal=excluded.normal
    WHERE fragments.display<>excluded.display`).run(page, title, fold(title));
  for (const [i, block] of blocks.entries())
    if (block.trim()) insert.run(page, "report", revision, i, block, fold(block));
}
export function noteText(db: Store, page: string, layer: string, item: StoredItem) {
  if (item.kind !== "text") return;
  const insert = db.prepare(
    "INSERT INTO fragments(page,layer,field,source,part,display,normal) VALUES(?,?,'note',?,?,?,?)",
  );
  for (const { source, part, text } of noteFragments(layer, item))
    insert.run(page, layer, source, part, text, fold(text));
}

export function checkIndex(db: Store) {
  db.exec("INSERT INTO lookup(lookup,rank) VALUES('integrity-check',1)");
}
// Canonical report text and active typed items are the only rebuild inputs.
export function rebuildText(db: Store) {
  return atomic(db, () => {
    db.exec("DELETE FROM fragments");
    for (const r of db
      .prepare(
        "SELECT p.id,p.title,p.latest,r.blocks FROM pages p JOIN reports r ON r.page=p.id AND r.id=p.latest",
      )
      .iterate()) {
      reportText(db, String(r.id), String(r.title), String(r.latest), JSON.parse(String(r.blocks)));
    }
    for (const r of db
      .prepare(
        "SELECT i.page,i.layer,i.data FROM items i JOIN layers l ON i.page=l.page AND i.layer=l.id WHERE l.removed=0 AND json_extract(i.data,'$.kind')='text'",
      )
      .iterate()) {
      noteText(db, String(r.page), String(r.layer), JSON.parse(String(r.data)));
    }
    db.exec("INSERT INTO lookup(lookup) VALUES('rebuild')");
    checkIndex(db);
  });
}
