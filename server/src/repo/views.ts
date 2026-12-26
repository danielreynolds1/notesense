import { createHmac, timingSafeEqual } from "node:crypto";
import {
  batchSize,
  type LayerView,
  type PageView,
  type Head,
  type Listing,
  type Items,
  type Payloads,
  type Revision,
} from "../../../web/src/repository/protocol";
import { activeViewer, allowed, permitted, type Viewer } from "./access";
import { atomic, digest, meta, type Store } from "./store";
import { check } from "./contract";

export const visible = "(l.audience='shared' OR l.author=$viewer) AND l.removed=0";
export const headFields = `p.id,p.analysis,p.title,p.latest,
 max(p.editedAt,coalesce(m.editedAt,0)) editedAt,p.version || coalesce(m.version,'') version`;
export const personalJoin = "LEFT JOIN personal m ON m.page=p.id AND m.author=$viewer";
export const parameters = (v: Viewer) => ({
  $groups: JSON.stringify(v.groups),
  $viewer: v.author.id,
});
export function head(db: Store, v: Viewer, page: string) {
  activeViewer(db, v);
  const row = db
    .prepare(`SELECT ${headFields} FROM pages p ${personalJoin} WHERE p.id=$page AND ${allowed}`)
    .get({ ...parameters(v), $page: page });
  check(row, "missing");
  return row as Head;
}
export function pageView(
  db: Store,
  v: Viewer,
  page: string,
  known?: string,
  previous?: [string, string][],
): PageView | null {
  return atomic(
    db,
    () => {
      const current = head(db, v, page);
      if (current.version === known) return null;
      const revisions = db
        .prepare("SELECT descriptor FROM reports WHERE page=? ORDER BY ordinal")
        .all(page)
        .map((r) => JSON.parse(String(r.descriptor)) as Revision);
      const permittedLayers = db
        .prepare(`SELECT l.id,l.author,l.label,l.name,l.audience,l.version,l.previous,l.retained FROM layers l
    WHERE l.page=$page AND ${visible} ORDER BY l.created,l.id`)
        .all({ $page: page, $viewer: v.author.id });
      const versions = new Map(previous);
      const refs = db.prepare(
        "SELECT id,version FROM items WHERE page=? AND layer=? AND position>=? ORDER BY position",
      );
      const layers = permittedLayers.map((row): LayerView => {
        const match = versions.get(String(row.id));
        const retain =
          match === row.version ? "all" : match === row.previous ? Number(row.retained) : 0;
        return {
          id: String(row.id),
          author: { id: String(row.author), name: String(row.label) },
          name: String(row.name),
          audience: row.audience as LayerView["audience"],
          version: String(row.version),
          ...(retain && { retain }),
          items:
            retain === "all"
              ? []
              : refs
                  .all(page, row.id!, retain)
                  .map((item) => [String(item.id), String(item.version)]),
        };
      });
      return { ...current, revisions, layers };
    },
    "read",
  );
}
export function readItems(db: Store, v: Viewer, page: string, body: Items): Payloads {
  return atomic(
    db,
    () => {
      const current = head(db, v, page);
      check(body.version === current.version, "stale");
      const find =
        db.prepare(`SELECT i.data FROM items i JOIN layers l ON i.page=l.page AND i.layer=l.id
    WHERE i.page=$page AND i.layer=$layer AND i.id=$item AND ${visible}`);
      return body.items.map(([layer, item]): Payloads[number] => {
        const row = find.get({ $page: page, $layer: layer, $item: item, $viewer: v.author.id });
        check(row, "missing");
        return [layer, JSON.parse(String(row.data))];
      });
    },
    "read",
  );
}
export function readResource(
  db: Store,
  v: Viewer,
  page: string,
  revision: string,
  resource: string,
) {
  return atomic(
    db,
    () => {
      permitted(db, v, page);
      const row = db
        .prepare("SELECT bytes,digest FROM resources WHERE page=? AND revision=? AND id=?")
        .get(page, revision, resource);
      check(row, "missing");
      check(row.bytes instanceof Uint8Array && digest(row.bytes) === row.digest, "unavailable");
      return row.bytes;
    },
    "read",
  );
}

// The token only carries an already visible sort key or a random event stamp.
// Never expose a global generation or invalidate another user's cursor for a private edit.
export function permissionScope(db: Store, v: Viewer) {
  const matches = db
    .prepare(
      "SELECT DISTINCT analysis FROM grants WHERE groupId IN (SELECT value FROM json_each(?)) ORDER BY analysis",
    )
    .all(JSON.stringify(v.groups));
  return digest(
    JSON.stringify([meta(db).epoch, v.author.id, v.context, matches.map((m) => m.analysis)]),
  );
}
function latest(db: Store, v: Viewer) {
  return String(
    db
      .prepare(`SELECT e.stamp FROM events e JOIN pages p ON p.id=e.page
  WHERE (e.viewer='' OR e.viewer=$viewer) AND ${allowed} ORDER BY e.sequence DESC LIMIT 1`)
      .get(parameters(v))?.stamp ?? "",
  );
}
function tag(v: Viewer, scope: string, body: string) {
  return createHmac("sha256", v.cursorKey)
    .update(JSON.stringify([scope, body]))
    .digest();
}
function sign(v: Viewer, scope: string, data: unknown) {
  const body = Buffer.from(JSON.stringify(data)).toString("base64url");
  return body + "." + tag(v, scope, body).toString("base64url");
}
function open(v: Viewer, scope: string, value: string) {
  const pieces = value.split(".");
  const [body, signature] = pieces;
  check(
    value.length <= 2048 &&
      pieces.length === 2 &&
      body &&
      signature &&
      /^[\w-]{43}$/.test(signature),
    "cursor",
  );
  check(timingSafeEqual(tag(v, scope, body), Buffer.from(signature, "base64url")), "cursor");
  const data = JSON.parse(Buffer.from(body, "base64url").toString());
  check(data.expires > Date.now(), "cursor");
  return data;
}
export type Position = Pick<Head, "id" | "editedAt">;
export function windowOf<T extends Head>(
  db: Store,
  v: Viewer,
  scope: string,
  after: string | undefined,
  select: (key: Position) => T[],
): Listing<T> {
  activeViewer(db, v);
  let current: string | undefined;
  const signature = () =>
    (current ??= JSON.stringify([scope, permissionScope(db, v), latest(db, v)]));
  const key =
    after === undefined
      ? { id: "", editedAt: Number.MAX_SAFE_INTEGER }
      : (open(v, signature(), after) as Position);
  const rows = select(key);
  const last = rows[batchSize - 1];
  return {
    rows: rows.slice(0, batchSize),
    after:
      rows.length > batchSize && last
        ? sign(v, signature(), {
            id: last.id,
            editedAt: last.editedAt,
            expires: Date.now() + 300_000,
          })
        : null,
  };
}
// Read the two disjoint ordered streams through their own recency indexes.
// The outer merge sorts at most twice the requested window.
export const recentSql = `SELECT * FROM (
  SELECT * FROM (SELECT ${headFields} FROM pages p INDEXED BY recent ${personalJoin}
   WHERE p.editedAt<=$time AND (p.editedAt<$time OR p.id>$last)
   AND (m.editedAt IS NULL OR p.editedAt>=m.editedAt) AND ${allowed}
   ORDER BY p.editedAt DESC,p.id LIMIT $limit)
  UNION ALL
  SELECT * FROM (SELECT ${headFields} FROM personal m INDEXED BY mine CROSS JOIN pages p ON p.id=m.page
   WHERE m.author=$viewer AND m.editedAt<=$time AND (m.editedAt<$time OR m.page>$last)
   AND m.editedAt>p.editedAt AND ${allowed}
   ORDER BY m.editedAt DESC,m.page LIMIT $limit)
 ) ORDER BY editedAt DESC,id LIMIT $limit`;
export function recent(db: Store, v: Viewer, key: Position, limit: number) {
  return db
    .prepare(recentSql)
    .all({ ...parameters(v), $last: key.id, $time: key.editedAt, $limit: limit }) as Head[];
}
export function list(db: Store, v: Viewer, after?: string) {
  return atomic(
    db,
    () => windowOf(db, v, "list", after, (key) => recent(db, v, key, batchSize + 1)),
    "read",
  );
}
export function changes(db: Store, v: Viewer, since?: string) {
  return atomic(
    db,
    () => {
      activeViewer(db, v);
      const scope = "changes/" + permissionScope(db, v);
      const prior = since === undefined ? undefined : open(v, scope, since);
      const at = prior?.stamp
        ? db.prepare("SELECT sequence FROM events WHERE stamp=?").get(prior.stamp)?.sequence
        : 0;
      check(at !== undefined, "cursor");
      const rows = prior
        ? db
            .prepare(`SELECT e.stamp,e.page FROM events e JOIN pages p ON p.id=e.page
    WHERE e.sequence>$at AND (e.viewer='' OR e.viewer=$viewer) AND ${allowed}
    ORDER BY e.sequence LIMIT 101`)
            .all({ ...parameters(v), $at: at })
        : [];
      const pageIds = new Set(rows.slice(0, 100).map((r) => String(r.page)));
      const stamp = rows[99]?.stamp ?? rows.at(-1)?.stamp ?? prior?.stamp ?? latest(db, v);
      return {
        rows: [...pageIds].map((id) => head(db, v, id)),
        more: rows.length > 100,
        since:
          since && prior?.stamp === stamp
            ? since
            : sign(v, scope, { stamp, expires: Date.now() + 300_000 }),
      };
    },
    "read",
  );
}
