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
import { atomic, digest, meta, one, rows, type Store } from "./store";
import { check } from "./contract";

export const visible = "(l.audience='shared' OR l.author=$2) AND NOT l.removed";
export const headFields = `p.id,p.analysis,p.title,p.latest,
 greatest(p.edited_at,m.edited_at)::float8 AS "editedAt",p.version||coalesce(m.version,'') AS version`;
export const personalJoin = "LEFT JOIN personal m ON m.page=p.id AND m.author=$2";
export async function head(db: Store, v: Viewer, page: string) {
  await activeViewer(db, v);
  const row = await one<Head>(
    db,
    `SELECT ${headFields} FROM pages p ${personalJoin} WHERE p.id=$3 AND ${allowed}`,
    v.groups,
    v.author.id,
    page,
  );
  check(row, "missing");
  return row;
}
export function pageView(
  db: Store,
  v: Viewer,
  page: string,
  known?: string,
  previous?: [string, string][],
) {
  return atomic(
    db,
    async (): Promise<PageView | null> => {
      const current = await head(db, v, page);
      if (current.version === known) return null;
      const revisions = (
        await rows<{ descriptor: Revision }>(
          db,
          "SELECT descriptor FROM reports WHERE page=$1 ORDER BY ordinal",
          page,
        )
      ).map((r) => r.descriptor);
      const permittedLayers = await rows(
        db,
        `SELECT l.id,l.author,l.label,l.name,l.audience,l.version,l.previous,l.retained
      FROM layers l WHERE l.page=$1 AND ${visible} ORDER BY l.created,l.id`,
        page,
        v.author.id,
      );
      const versions = new Map(previous);
      const layers: LayerView[] = [];
      for (const row of permittedLayers) {
        const match = versions.get(row.id);
        const retain = match === row.version ? "all" : match === row.previous ? row.retained : 0;
        const refs =
          retain === "all"
            ? []
            : await rows(
                db,
                "SELECT id,version FROM items WHERE page=$1 AND layer=$2 AND position>=$3 ORDER BY position",
                page,
                row.id,
                retain,
              );
        layers.push({
          id: row.id,
          author: { id: row.author, name: row.label },
          name: row.name,
          audience: row.audience,
          version: row.version,
          ...(retain && { retain }),
          items: refs.map((r) => [r.id, r.version]),
        });
      }
      return { ...current, revisions, layers };
    },
    "read",
  );
}
export function readItems(db: Store, v: Viewer, page: string, body: Items) {
  return atomic(
    db,
    async (): Promise<Payloads> => {
      const current = await head(db, v, page);
      check(body.version === current.version, "stale");
      const found = await rows(
        db,
        `SELECT i.layer,i.data FROM unnest($3::text[],$4::text[]) WITH ORDINALITY AS x(layer,item,n)
     JOIN items i ON i.page=$1 AND i.layer=x.layer AND i.id=x.item JOIN layers l ON l.page=i.page AND l.id=i.layer
     WHERE ${visible} ORDER BY x.n`,
        page,
        v.author.id,
        body.items.map((p) => p[0]),
        body.items.map((p) => p[1]),
      );
      check(found.length === body.items.length, "missing");
      return found.map((row) => [row.layer, row.data]);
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
    async () => {
      await permitted(db, v, page);
      const row = await one(
        db,
        "SELECT bytes,digest FROM resources WHERE page=$1 AND revision=$2 AND id=$3",
        page,
        revision,
        resource,
      );
      check(row, "missing");
      check(row.bytes instanceof Uint8Array && digest(row.bytes) === row.digest, "unavailable");
      return row.bytes;
    },
    "read",
  );
}
async function permissionScope(db: Store, v: Viewer) {
  const matches = await rows(
    db,
    "SELECT DISTINCT analysis FROM grants WHERE group_id=ANY($1::text[]) ORDER BY analysis",
    v.groups,
  );
  return digest(
    JSON.stringify([
      (await meta(db)).epoch,
      v.author.id,
      v.context,
      matches.map((m) => m.analysis),
    ]),
  );
}
async function latest(db: Store, v: Viewer) {
  const row = await one(
    db,
    `SELECT e.stamp FROM events e WHERE (e.viewer='' OR e.viewer=$2) AND EXISTS(
   SELECT 1 FROM grants g WHERE g.analysis=e.analysis AND g.group_id=ANY($1::text[]))
   ORDER BY e.sequence DESC LIMIT 1`,
    v.groups,
    v.author.id,
  );
  return row?.stamp ?? "";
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

export async function windowOf<T extends Head>(
  db: Store,
  v: Viewer,
  scope: string,
  after: string | undefined,
  select: (key: Position) => Promise<T[]>,
): Promise<Listing<T>> {
  await activeViewer(db, v);
  let current: string | undefined;
  const signature = async () =>
    (current ??= JSON.stringify([scope, await permissionScope(db, v), await latest(db, v)]));
  const key =
    after === undefined
      ? { id: "", editedAt: Number.MAX_SAFE_INTEGER }
      : (open(v, await signature(), after) as Position);
  const items = await select(key),
    last = items[batchSize - 1];
  return {
    rows: items.slice(0, batchSize),
    after:
      items.length > batchSize && last
        ? sign(v, await signature(), {
            id: last.id,
            editedAt: last.editedAt,
            expires: Date.now() + 300000,
          })
        : null,
  };
}
// Merge the disjoint shared and personal streams at the visible sort key.
export const recentSql = `SELECT * FROM (
  (SELECT ${headFields} FROM pages p ${personalJoin}
   WHERE p.edited_at<=$3 AND (p.edited_at<$3 OR p.id>$4) AND (m.edited_at IS NULL OR p.edited_at>=m.edited_at) AND ${allowed}
   ORDER BY p.edited_at DESC,p.id LIMIT $5)
  UNION ALL
  (SELECT ${headFields} FROM personal m JOIN pages p ON p.id=m.page
   WHERE m.author=$2 AND m.edited_at<=$3 AND (m.edited_at<$3 OR m.page>$4) AND m.edited_at>p.edited_at AND ${allowed}
   ORDER BY m.edited_at DESC,m.page LIMIT $5)
 ) AS authorised ORDER BY "editedAt" DESC,id LIMIT $5`;
export function recent(db: Store, v: Viewer, key: Position, limit: number) {
  return rows<Head>(db, recentSql, v.groups, v.author.id, key.editedAt, key.id, limit);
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
    async () => {
      await activeViewer(db, v);
      const scope = "changes/" + (await permissionScope(db, v));
      const prior = since === undefined ? undefined : open(v, scope, since);
      const at = prior?.stamp
        ? (await one(db, "SELECT sequence FROM events WHERE stamp=$1", prior.stamp))?.sequence
        : 0;
      check(at !== undefined, "cursor");
      const events = prior
        ? await rows(
            db,
            `SELECT e.stamp,e.page FROM events e JOIN pages p ON p.id=e.page
     WHERE e.sequence>$3 AND (e.viewer='' OR e.viewer=$2) AND ${allowed}
     ORDER BY e.sequence LIMIT 101`,
            v.groups,
            v.author.id,
            at,
          )
        : [];
      const ids = [...new Set(events.slice(0, 100).map((r) => r.page))];
      const stamp =
        events[99]?.stamp ?? events.at(-1)?.stamp ?? prior?.stamp ?? (await latest(db, v));
      const updates = ids.length
        ? await rows<Head>(
            db,
            `SELECT ${headFields} FROM pages p ${personalJoin} WHERE ${allowed} AND p.id=ANY($3::text[]) ORDER BY array_position($3::text[],p.id)`,
            v.groups,
            v.author.id,
            ids,
          )
        : [];
      return {
        rows: updates,
        more: events.length > 100,
        since:
          since && prior?.stamp === stamp
            ? since
            : sign(v, scope, { stamp, expires: Date.now() + 300000 }),
      };
    },
    "read",
  );
}
