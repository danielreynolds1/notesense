import { randomUUID } from "node:crypto";
import type { Commit, LayerEdit, Outcome } from "../../../web/src/repository/protocol";
import { decodeItem, type StoredItem } from "../../../web/src/storage/document";
import { validatePlacement } from "../../../web/src/storage/background";
import type { Region } from "../../../web/src/model/background";
import { validateLayerName } from "../../../web/src/model/layerNames";
import { activeViewer, permitted, type Viewer } from "./access";
import { check, validate } from "./contract";
import { commit, changed } from "./journal";
import { noteText } from "./projection";
import type { Store } from "./store";

type ItemsEdit = Extract<LayerEdit, { kind: "items" }>;
function editItems(db: Store, page: string, edit: ItemsEdit) {
  const layer = edit.id;
  const last = db
    .prepare("SELECT position FROM items WHERE page=? AND layer=? ORDER BY position DESC LIMIT 1")
    .get(page, layer);
  const length = last ? Number(last.position) + 1 : 0;
  const find = db.prepare("SELECT 1 FROM items WHERE page=? AND layer=? AND id=?");
  const append =
    edit.remove.length === 0 &&
    edit.put.every(
      ([index, item], offset) => index === length + offset && !find.get(page, layer, item.id),
    );
  const prior = append
    ? []
    : db
        .prepare("SELECT id,position FROM items WHERE page=? AND layer=? ORDER BY position")
        .all(page, layer);
  let retained = length;
  const positions = new Map(prior.map((r) => [String(r.id), Number(r.position)]));
  const omitted = new Set(edit.remove);
  const remove = db.prepare("DELETE FROM items WHERE page=? AND layer=? AND id=?");
  const removeText = db.prepare("DELETE FROM fragments WHERE page=? AND field='note' AND source=?");
  for (const item of edit.remove) {
    retained = Math.min(retained, positions.get(item) ?? 0);
    check(remove.run(page, layer, item).changes === 1, "missing");
    removeText.run(page, JSON.stringify([layer, item]));
  }
  const size =
    length - edit.remove.length + edit.put.filter(([, i]) => !positions.has(i.id)).length;
  const occupied = new Set<number>();
  const save =
    db.prepare(`INSERT INTO items VALUES(?,?,?,?,?,?) ON CONFLICT(page,layer,id) DO UPDATE
   SET version=excluded.version,position=excluded.position,data=excluded.data`);
  const reports = new Map<string, Map<string, Region>>();
  for (const [index, item] of edit.put) {
    check(item.id.startsWith(layer + "_") && index < size && !occupied.has(index));
    retained = Math.min(retained, index, positions.get(item.id) ?? index);
    occupied.add(index);
    omitted.add(item.id);
    if (item.binding) {
      const { reference, key } = item.binding;
      if (!reports.has(reference)) {
        const row = db
          .prepare("SELECT regions FROM reports WHERE page=? AND id=?")
          .get(page, reference);
        check(row, "missing");
        const regions: Region[] = JSON.parse(String(row.regions));
        reports.set(reference, new Map(regions.map((r) => [r.key, r])));
      }
      const region = reports.get(reference)!.get(key);
      check(region);
      validate(() => validatePlacement(decodeItem(item), region.bounds));
    }
    const before = positions.has(item.id)
      ? db
          .prepare("SELECT data FROM items WHERE page=? AND layer=? AND id=?")
          .get(page, layer, item.id)
      : undefined;
    const stored = before ? (JSON.parse(String(before.data)) as StoredItem) : undefined;
    check(!stored || stored.kind === item.kind);
    save.run(page, layer, item.id, randomUUID(), index, JSON.stringify(item));
    if (
      item.kind === "text" &&
      (stored?.kind !== "text" || JSON.stringify(stored.doc) !== JSON.stringify(item.doc))
    ) {
      removeText.run(page, JSON.stringify([layer, item.id]));
      noteText(db, page, layer, item);
    }
  }
  // A put reserves one final slot. Fill gaps with the untouched items in
  // their existing relative order. Omission is never an implicit deletion.
  const move = db.prepare("UPDATE items SET position=? WHERE page=? AND layer=? AND id=?");
  let index = 0;
  for (const [item, old] of positions)
    if (!omitted.has(item)) {
      while (occupied.has(index)) index++;
      if (old !== index) move.run(index, page, layer, item);
      index++;
    }
  return retained;
}
function apply(db: Store, viewer: Viewer, page: string, edit: LayerEdit, now: number) {
  const { id, kind } = edit,
    author = viewer.author.id;
  const row = db
    .prepare("SELECT name,version,removed,audience FROM layers WHERE page=? AND id=? AND author=?")
    .get(page, id, author);
  const version = randomUUID();
  function checkName(name: string) {
    const others = db
      .prepare("SELECT id,name FROM layers WHERE page=? AND author=? AND removed=0")
      .all(page, author);
    check(validateLayerName(others as { name: string; id: string }[], id, name).valid);
    return name.toLowerCase();
  }
  if (kind === "create") {
    // Scope fresh keys so probing a colleague's hidden identifier can't
    // distinguish an existing private layer from an unused one.
    check(id.startsWith(author + "_") && /^[a-zA-Z0-9-]{1,96}$/.test(id.slice(author.length + 1)));
    check(!row, "stale");
    db.prepare(`INSERT INTO layers(page,id,author,label,audience,name,folded,version,created)
       VALUES(?,?,?,?,?,?,?,?,?)`).run(
      page,
      id,
      author,
      viewer.author.name,
      edit.audience,
      edit.name,
      checkName(edit.name),
      version,
      now,
    );
    return { version, shared: edit.audience === "shared" };
  }
  check(row, "missing");
  check(row.version === edit.base && Boolean(row.removed) === (kind === "restore"), "stale");
  const retained = kind === "items" ? editItems(db, page, edit) : 0;
  if (kind === "rename")
    db.prepare("UPDATE layers SET name=?,folded=? WHERE page=? AND id=?").run(
      edit.name,
      checkName(edit.name),
      page,
      id,
    );
  if (kind === "remove") db.prepare("DELETE FROM fragments WHERE page=? AND layer=?").run(page, id);
  if (kind === "restore") {
    checkName(String(row.name));
    for (const r of db
      .prepare("SELECT data FROM items WHERE page=? AND layer=?")
      .iterate(page, id)) {
      noteText(db, page, id, JSON.parse(String(r.data)));
    }
  }
  db.prepare(
    "UPDATE layers SET previous=version,retained=?,removed=?,version=? WHERE page=? AND id=?",
  ).run(retained, Number(kind === "remove"), version, page, id);
  return { version, shared: row.audience === "shared" };
}
export function annotate(
  db: Store,
  history: string,
  v: Viewer,
  page: string,
  body: Commit,
): Outcome {
  const { mutation, epoch, edits } = body,
    actor = v.author.id;
  return commit(
    db,
    history,
    { actor, epoch, mutation, request: { page, body } },
    () => permitted(db, v, page),
    () => {
      permitted(db, v, page);
      db.prepare("INSERT OR IGNORE INTO people VALUES(?)").run(actor);
      const now = Date.now(),
        scopes = new Set<string>();
      const versions = edits.map((edit): [string, string] => {
        const result = apply(db, v, page, edit, now);
        scopes.add(result.shared ? "" : actor);
        return [edit.id, result.version];
      });
      for (const scope of scopes) changed(db, page, scope, now);
      activeViewer(db, v);
      return { mutation, versions };
    },
  );
}
