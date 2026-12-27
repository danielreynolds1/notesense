import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Commit, LayerEdit, Outcome } from "../../../web/src/repository/protocol";
import { decodeItem, type StoredItem } from "../../../web/src/storage/document";
import { validatePlacement } from "../../../web/src/storage/background";
import type { Region } from "../../../web/src/model/background";
import { validateLayerName } from "../../../web/src/model/layerNames";
import { activeViewer, permitted, type Viewer } from "./access";
import { check, validate } from "./contract";
import { commit, changed } from "./journal";
import { insertFragments, itemFragments, type Fragment } from "./projection";
import { one, rows, type Store } from "./store";

type ItemsEdit = Extract<LayerEdit, { kind: "items" }>;
async function editItems(db: Store, page: string, edit: ItemsEdit) {
  const layer = edit.id;
  const touched = [...edit.remove, ...edit.put.map(([, item]) => item.id)];
  const prior = await rows<{ id: string; position: number; data: StoredItem }>(
    db,
    "SELECT id,position,data FROM items WHERE page=$1 AND layer=$2 AND id=ANY($3::text[])",
    page,
    layer,
    touched,
  );
  const old = new Map(prior.map((row) => [row.id, row]));
  const last = await one(
    db,
    "SELECT position FROM items WHERE page=$1 AND layer=$2 ORDER BY position DESC LIMIT 1",
    page,
    layer,
  );
  const length = last ? Number(last.position) + 1 : 0;
  const size = length + edit.put.length - old.size;
  const occupied = new Set<number>(),
    texts: string[] = [],
    fragments: Fragment[] = [];
  let retained = length;
  for (const id of edit.remove) {
    const row = old.get(id);
    check(row, "missing");
    if (row.data.kind === "text") texts.push(JSON.stringify([layer, id]));
    retained = Math.min(retained, row.position);
  }
  const reports = new Map<string, Map<string, Region>>();
  const upserts = [];
  for (const [position, item] of edit.put) {
    check(item.id.startsWith(layer + "_") && position < size && !occupied.has(position));
    const before = old.get(item.id);
    check(!before || before.data.kind === item.kind);
    occupied.add(position);
    retained = Math.min(retained, position, before?.position ?? length);
    if (item.binding) {
      const { reference, key } = item.binding;
      if (!reports.has(reference)) {
        const report = await one<{ regions: Region[] }>(
          db,
          "SELECT regions FROM reports WHERE page=$1 AND id=$2",
          page,
          reference,
        );
        check(report, "missing");
        reports.set(reference, new Map(report.regions.map((r) => [r.key, r])));
      }
      const region = reports.get(reference)!.get(key);
      check(region);
      validate(() => validatePlacement(decodeItem(item), region.bounds));
    }
    upserts.push({ page, layer, id: item.id, version: randomUUID(), position, data: item });
    if (
      item.kind === "text" &&
      (before?.data.kind !== "text" || !isDeepStrictEqual(before.data.doc, item.doc))
    ) {
      if (before) texts.push(JSON.stringify([layer, item.id]));
      fragments.push(...itemFragments(page, layer, item));
    }
  }
  // Preserve the relative order of every omitted item. The common append
  // case does not read or rewrite any preceding item bodies or positions.
  if (retained < length) {
    const ordered = await rows(
      db,
      "SELECT id,position FROM items WHERE page=$1 AND layer=$2 AND position>=$3 ORDER BY position",
      page,
      layer,
      retained,
    );
    const moves = [];
    let index = retained;
    for (const row of ordered) {
      if (old.has(row.id)) continue;
      while (occupied.has(index)) index++;
      if (index !== row.position) moves.push({ id: row.id, position: index });
      index++;
    }
    if (moves.length)
      await db.query(
        `UPDATE items i SET position=m.position FROM jsonb_to_recordset($3) AS m(id text,position int)
      WHERE i.page=$1 AND i.layer=$2 AND i.id=m.id`,
        [page, layer, JSON.stringify(moves)],
      );
  }
  if (edit.remove.length)
    await db.query("DELETE FROM items WHERE page=$1 AND layer=$2 AND id=ANY($3::text[])", [
      page,
      layer,
      edit.remove,
    ]);
  if (upserts.length)
    await db.query(
      `INSERT INTO items SELECT * FROM jsonb_populate_recordset(null::items,$1)
   ON CONFLICT(page,layer,id) DO UPDATE SET version=excluded.version,position=excluded.position,data=excluded.data`,
      [JSON.stringify(upserts)],
    );
  if (texts.length)
    await db.query(
      "DELETE FROM fragments WHERE page=$1 AND field='note' AND source=ANY($2::text[])",
      [page, texts],
    );
  await insertFragments(db, fragments);
  return retained;
}
async function apply(db: Store, v: Viewer, page: string, edit: LayerEdit, now: number) {
  const { id, kind } = edit,
    author = v.author.id;
  const row = await one(
    db,
    "SELECT name,version,removed,audience FROM layers WHERE page=$1 AND id=$2 AND author=$3 FOR UPDATE",
    page,
    id,
    author,
  );
  const version = randomUUID();
  const checkName = async (name: string) => {
    const others = await rows<{ id: string; name: string }>(
      db,
      "SELECT id,name FROM layers WHERE page=$1 AND author=$2 AND NOT removed",
      page,
      author,
    );
    check(validateLayerName(others, id, name).valid);
    return name.toLowerCase();
  };
  if (kind === "create") {
    // Scope fresh keys so probing a colleague's hidden ID cannot reveal it.
    check(id.startsWith(author + "_") && /^[a-zA-Z0-9-]{1,96}$/.test(id.slice(author.length + 1)));
    check(!row, "stale");
    await db.query(
      `INSERT INTO layers(page,id,author,label,audience,name,folded,version,created)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        page,
        id,
        author,
        v.author.name,
        edit.audience,
        edit.name,
        await checkName(edit.name),
        version,
        now,
      ],
    );
    return { version, shared: edit.audience === "shared" };
  }
  check(row, "missing");
  check(row.version === edit.base && row.removed === (kind === "restore"), "stale");
  const retained = kind === "items" ? await editItems(db, page, edit) : 0;
  if (kind === "rename")
    await db.query("UPDATE layers SET name=$1,folded=$2 WHERE page=$3 AND id=$4", [
      edit.name,
      await checkName(edit.name),
      page,
      id,
    ]);
  if (kind === "remove")
    await db.query("DELETE FROM fragments WHERE page=$1 AND layer=$2", [page, id]);
  if (kind === "restore") {
    await checkName(row.name);
    const typed = await rows(
      db,
      "SELECT data FROM items WHERE page=$1 AND layer=$2 AND data->>'kind'='text'",
      page,
      id,
    );
    await insertFragments(
      db,
      typed.flatMap((r) => itemFragments(page, id, r.data)),
    );
  }
  await db.query(
    "UPDATE layers SET previous=version,retained=$1,removed=$2,version=$3 WHERE page=$4 AND id=$5",
    [retained, kind === "remove", version, page, id],
  );
  return { version, shared: row.audience === "shared" };
}
export function annotate(
  db: Store,
  history: string,
  v: Viewer,
  page: string,
  body: Commit,
): Promise<Outcome> {
  const { mutation, epoch, edits } = body,
    actor = v.author.id;
  return commit(
    db,
    history,
    { actor, epoch, mutation, request: { page, body } },
    () => permitted(db, v, page),
    async () => {
      await permitted(db, v, page);
      await db.query("INSERT INTO people VALUES($1) ON CONFLICT DO NOTHING", [actor]);
      const now = Date.now(),
        scopes = new Set<string>();
      const versions: Outcome["versions"] = [];
      for (const edit of edits) {
        const result = await apply(db, v, page, edit, now);
        scopes.add(result.shared ? "" : actor);
        versions.push([edit.id, result.version]);
      }
      for (const scope of scopes) await changed(db, page, scope, now);
      await activeViewer(db, v);
      return { mutation, versions };
    },
  );
}
