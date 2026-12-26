import type { StatementSync } from "node:sqlite";
import { batchSize, type Query, type Hit, type Head } from "../../../web/src/repository/protocol";
import { excerpt, fold } from "../normalise";
import { check } from "./contract";
import { atomic, type Store } from "./store";
import { allowed, activeViewer, type Viewer } from "./access";
import { headFields, parameters, personalJoin, recent, visible, windowOf } from "./views";

export function trigrams(value: string) {
  const points = Array.from(value);
  if (points.length < 3) return null;
  const last = points.length - 3;
  const quoted = new Set<string>();
  for (let i = 0; i <= Math.min(23, last); i++) {
    const start = last > 23 ? Math.floor((i * last) / 23) : i;
    quoted.add(
      '"' +
        points
          .slice(start, start + 3)
          .join("")
          .replaceAll('"', '""') +
        '"',
    );
  }
  return [...quoted].join(" AND ");
}

const eligible = `${allowed} AND (f.layer IS NULL OR (${visible})) AND instr(f.normal,$query)>0`;
const audience = "LEFT JOIN layers l ON l.page=f.page AND l.id=f.layer";
const at = "max(p.editedAt,coalesce(m.editedAt,0))";
// Anchor the plan on FTS rowids. Check access before grouping or taking
// lookahead. Never cap candidate rowids (denied matches may vastly outnumber hits).
export const indexedSql = `SELECT DISTINCT ${headFields}
  FROM lookup CROSS JOIN fragments f ON f.id=lookup.rowid CROSS JOIN pages p ON p.id=f.page
  ${personalJoin} ${audience}
  WHERE lookup MATCH $pattern AND ${eligible}
  AND (${at}<$time OR (${at}=$time AND p.id>$last))
  ORDER BY editedAt DESC,p.id LIMIT ${batchSize + 1}`;
const best = `SELECT f.field,f.source,f.display,f.normal FROM fragments f
  JOIN pages p ON p.id=f.page ${audience}
  WHERE f.page=$page AND ${eligible}
  ORDER BY CASE f.field WHEN 'title' THEN 0 WHEN 'note' THEN 1 ELSE 2 END,f.source,f.part LIMIT 1`;
function match(
  statement: StatementSync,
  page: Head,
  params: ReturnType<typeof parameters>,
  query: string,
): Hit | undefined {
  const row = statement.get({ ...params, $page: page.id, $query: query });
  if (!row) return;
  const field = row.field as Hit["field"];
  return {
    ...page,
    field,
    excerpt: excerpt(String(row.display), String(row.normal), query),
    ...(field === "report" && { revision: String(row.source) }),
  };
}
export function search(db: Store, v: Viewer, input: Query, cancel?: Int32Array) {
  const query = fold(input.query.trim()),
    pattern = trigrams(query);
  check(query);
  const checkActive = () => {
    check(!cancel || !Atomics.load(cancel, 0), "busy");
    check(!Atomics.load(v.revoked, 0) && v.validUntil > Date.now(), "sign_in");
  };
  return atomic(
    db,
    () =>
      windowOf<Hit>(db, v, "search/" + query, input.after, (key) => {
        const params = parameters(v);
        const text = db.prepare(best);
        const hits: Hit[] = [];
        let position = key;
        // One window for common terms. Short inputs have no trigrams and
        // use the same ordered scan, checking cancellation between each page.
        do {
          checkActive();
          const window = recent(db, v, position, 96);
          for (const page of window) {
            checkActive();
            const hit = match(text, page, params, query);
            if (hit) hits.push(hit);
            if (hits.length > batchSize) return hits;
          }
          if (window.length < 96) return hits;
          position = window.at(-1)!;
        } while (!pattern);
        checkActive();
        const rows = db.prepare(indexedSql).all({
          ...params,
          $pattern: pattern,
          $query: query,
          $time: key.editedAt,
          $last: key.id,
        }) as Head[];
        checkActive();
        return rows.map((row) => match(text, row, params, query)!);
      }),
    "read",
  );
}
export function timedSearch(
  db: Store,
  viewer: Viewer,
  input: Query,
  cancel: Int32Array,
  submitted: number,
) {
  const start = performance.now();
  const result = search(db, viewer, input, cancel);
  activeViewer(db, viewer);
  return { result, queue: start - submitted, sqlite: performance.now() - start };
}
