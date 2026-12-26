import {
  batchSize,
  type Query,
  type Hit,
  type Head,
  type Listing,
} from "../../../web/src/repository/protocol";
import { excerpt, fold } from "../normalise";
import { check } from "./contract";
import { atomic, meta, rows, type Store, type Meta } from "./store";
import { allowed, activeViewer, type Viewer } from "./access";
import { headFields, personalJoin, recentSql, visible, windowOf } from "./views";

// The optional benchmark adapter supplies only candidate IDs. Null requires
// a complete native query (lagging checkpoint, timeout, incomplete batch).
export type Candidates = (
  query: string,
  state: Meta,
  cancel?: Int32Array,
) => Promise<string[] | null>;
type Matched = Head & { source: string; display: string; normal: string; field: Hit["field"] };
// Most fragments are reports. Probe the exact layer only for note hits.
// A denormalised copy of audience or author could go stale on removal.
const eligible = `(f.layer IS NULL OR (SELECT ${visible} FROM layers l
  WHERE l.page=f.page COLLATE "default" AND l.id=f.layer))`;
const priority = "CASE f.field WHEN 'title' THEN 0 WHEN 'note' THEN 1 ELSE 2 END,f.source,f.part";
const at = "greatest(p.edited_at,m.edited_at)";
const columns = "f.field,f.source,f.display,f.normal";
// Keep the indexed matches as the driving side. With thousands of newer
// denied matches a flattened join can otherwise hash every page per keystroke.
const candidateSql = (predicate: string) => `SELECT * FROM (
 SELECT DISTINCT ON (p.id) ${headFields},${columns}
 FROM fragments f JOIN LATERAL
   (SELECT * FROM pages WHERE id=f.page OFFSET 0) p ON true ${personalJoin}
 WHERE ${predicate} AND ${eligible} AND ${allowed}
   AND (${at}<$3 OR (${at}=$3 AND p.id>$4))
 ORDER BY p.id,${priority}
) AS matches ORDER BY "editedAt" DESC,id LIMIT ${batchSize + 1}`;
export const indexedSql = candidateSql("f.normal LIKE $5 ESCAPE '!'");
const secondarySql = candidateSql("f.page=ANY($6::text[]) AND strpos(f.normal,$5)>0");
// Always permit only eligible pages into the window. A single lateral
// join finds the best eligible fragment per page without a client round trip per row.
export const scanSql = `SELECT h.*,best.* FROM (${recentSql}) AS h
 LEFT JOIN LATERAL (
   SELECT ${columns} FROM fragments f
   WHERE f.page=h.id AND ${eligible} AND strpos(f.normal,$6)>0
   ORDER BY ${priority} LIMIT 1
 ) AS best ON true ORDER BY h."editedAt" DESC,h.id`;
export const patternFor = (query: string) => "%" + query.replace(/[!%_]/g, "!$&") + "%";
function hit({ normal, display, source, ...page }: Matched, query: string): Hit {
  return {
    ...page,
    excerpt: excerpt(display, normal, query),
    ...(page.field === "report" && { revision: source }),
  };
}
type Timings = { secondary: number; fallback: boolean; used: boolean };
export async function search(
  db: Store,
  v: Viewer,
  input: Query,
  cancel?: Int32Array,
  candidates?: Candidates,
  spans?: Timings,
): Promise<Listing<Hit>> {
  const query = fold(input.query.trim());
  check(query);
  const indexed = /[\p{Letter}\p{Number}]{3}/u.test(query);
  const checkActive = () => {
    check(!cancel || !Atomics.load(cancel, 0), "busy");
    check(!Atomics.load(v.revoked, 0) && v.validUntil > Date.now(), "sign_in");
  };
  return atomic(
    db,
    () =>
      windowOf<Hit>(db, v, "search/" + query, input.after, async (key) => {
        const hits: Hit[] = [];
        const windowSize = indexed ? 96 : 512;
        let position = key;
        do {
          checkActive();
          const window = await rows<Matched>(
            db,
            scanSql,
            v.groups,
            v.author.id,
            position.editedAt,
            position.id,
            windowSize,
            query,
          );
          checkActive();
          for (const row of window) {
            if (row.field) hits.push(hit(row, query));
            if (hits.length > batchSize) return hits;
          }
          if (window.length < windowSize) return hits;
          position = window.at(-1)!;
        } while (!indexed);
        const params = [v.groups, v.author.id, key.editedAt, key.id];
        let ids: string[] | null = null;
        if (candidates) {
          const start = performance.now(),
            state = await meta(db);
          ids = await candidates(query, state, cancel).catch(() => null);
          if (spans) {
            spans.secondary = performance.now() - start;
            spans.used = ids !== null;
            spans.fallback = ids === null;
          }
          checkActive();
        }
        const found =
          ids === null
            ? await rows<Matched>(db, indexedSql, ...params, patternFor(query))
            : await rows<Matched>(db, secondarySql, ...params, query, ids);
        checkActive();
        return found.map((r) => hit(r, query));
      }),
    "read",
  );
}
export async function timedSearch(
  db: Store,
  viewer: Viewer,
  input: Query,
  cancel: Int32Array,
  submitted: number,
  candidates?: Candidates,
) {
  const start = performance.now(),
    spans: Timings = { secondary: 0, fallback: false, used: false };
  const result = await search(db, viewer, input, cancel, candidates, spans);
  await activeViewer(db, viewer);
  return {
    result,
    queue: start - submitted,
    database: performance.now() - start - spans.secondary,
    ...spans,
  };
}
