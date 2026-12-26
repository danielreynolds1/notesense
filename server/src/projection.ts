import type { Manifest, Payloads } from "../../web/src/sync/protocol";
import { titleFragment, noteFragments, worksheetFragments, type Fragment } from "./fragments";
import { fold } from "./normalise";
import { ensure } from "./contract";
import { transaction, type Db } from "./database";

// Keep the ordinary text rows authoritative for FTS. Only changed strings
// reach the tokenizer. Moves, order changes and ink preserve existing rowids.
export function project(
  db: Db,
  manifest: Manifest,
  changed: Payloads,
  worksheet?: readonly string[],
) {
  ensure(db.isTransaction);
  const { id, layers, background } = manifest.page;
  const upsert = db.prepare(`INSERT INTO fragments(page,field,source,part,position,display,normal)
    VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(page,field,source,part) DO UPDATE SET display=excluded.display,normal=excluded.normal,position=excluded.position
    WHERE fragments.display<>excluded.display OR fragments.position<>excluded.position`);
  const cut = db.prepare("DELETE FROM fragments WHERE page=? AND field=? AND source=? AND part>=?");
  function put({ field, source, part, text }: Fragment, position = 0) {
    upsert.run(id, field, source, part, position, text, fold(text));
  }
  put(titleFragment(manifest.title));

  const existing = db
    .prepare("SELECT source,position FROM fragments WHERE page=? AND field='note' AND part=0")
    .all(id);
  const notes = changed.filter(([, item]) => item.kind === "text");
  if (existing.length || notes.length) {
    const positions = new Map<string, number>();
    for (const layer of layers)
      for (const [key] of layer.items)
        positions.set(JSON.stringify([layer.id, key]), positions.size);
    const move = db.prepare(
      "UPDATE fragments SET position=? WHERE page=? AND field='note' AND source=?",
    );
    const nowInk = new Set(
      changed
        .filter(([, item]) => item.kind === "stroke")
        .map(([layer, i]) => JSON.stringify([layer, i.id])),
    );
    for (const row of existing) {
      const source = String(row.source);
      const order = positions.get(source);
      if (order === undefined || nowInk.has(source)) cut.run(id, "note", source, 0);
      else if (order !== row.position) move.run(order, id, source);
    }
    for (const [layer, item] of notes) {
      const source = JSON.stringify([layer, item.id]);
      const position = positions.get(source);
      ensure(position !== undefined);
      const fragments = noteFragments(layer, item);
      for (const fragment of fragments) put(fragment, position);
      cut.run(id, "note", source, fragments.length);
    }
  }
  if (worksheet !== undefined) {
    const latest = background.at(-1);
    ensure(latest);
    db.prepare("DELETE FROM fragments WHERE page=? AND field='worksheet'").run(id);
    for (const fragment of worksheetFragments(latest.id, worksheet)) put(fragment);
  }
}

export function unpublish(db: Db, id: string) {
  ensure(db.isTransaction);
  db.prepare("DELETE FROM fragments WHERE page=?").run(id);
}

export function checkIndex(db: Db) {
  db.exec("INSERT INTO lookup(lookup,rank) VALUES('integrity-check',1)");
}

export function rebuildIndex(db: Db) {
  transaction(db, () => {
    db.exec("INSERT INTO lookup(lookup) VALUES('rebuild')");
    checkIndex(db);
  });
}
