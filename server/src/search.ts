import type { StatementSync } from "node:sqlite";
import { batchSize, type Hit, type Matches, type SearchQuery } from "../../web/src/sync/protocol";
import { ensure } from "./contract";
import { transaction, type Db } from "./database";
import { cursor, highWater, resume } from "./cursors";
import { excerpt, queryText } from "./normalise";

const lookahead = batchSize + 1;
const recentBudget = 384 * 1024;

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

type Row = Pick<Hit, "id" | "editedAt" | "title" | "version">;
const windowSql = `SELECT id,title,version,editedAt FROM pages INDEXED BY recent
  WHERE expiresAt IS NULL AND editedAt<=? AND (editedAt<? OR id>?)
  ORDER BY editedAt DESC,id LIMIT 100`;
export const indexedSql = `SELECT p.id,p.title,p.version,p.editedAt FROM (
  SELECT DISTINCT f.page FROM lookup JOIN fragments f ON f.id=lookup.rowid
  WHERE lookup MATCH ? AND instr(f.normal,?)>0
) m CROSS JOIN pages p ON p.id=m.page
WHERE p.expiresAt IS NULL AND (p.editedAt<? OR (p.editedAt=? AND p.id>?))
ORDER BY p.editedAt DESC,p.id LIMIT ?`;
const best = `SELECT field,source,display,normal FROM fragments WHERE page=? AND instr(normal,?)>0
  ORDER BY CASE field WHEN 'title' THEN 0 WHEN 'note' THEN 1 ELSE 2 END,position,part LIMIT 1`;

function match(statement: StatementSync, page: Row, query: string): Hit | undefined {
  const fragment = statement.get(page.id, query);
  if (!fragment) return;
  const field = fragment.field as Hit["field"];
  return {
    ...page,
    field,
    excerpt: excerpt(String(fragment.display), String(fragment.normal), query),
    ...(field === "worksheet" && { edition: String(fragment.source) }),
  };
}

function check(flag: Int32Array | undefined) {
  if (flag) ensure(!Atomics.load(flag, 0), "busy");
}

export function search(db: Db, input: SearchQuery, cancel?: Int32Array): Matches {
  check(cancel);
  const query = queryText(input.query);
  const pattern = trigrams(query);
  const scope = "search/" + query;
  return transaction(
    db,
    () => {
      const sequence = highWater(db);
      const key = input.after === undefined ? undefined : resume(db, scope, input.after);
      ensure(!key || key.sequence === sequence, "cursor");
      const at = key?.at ?? Number.MAX_SAFE_INTEGER,
        id = key?.id ?? "";
      const slice = db.prepare(windowSql);
      const text = db.prepare(best);
      const weight = db.prepare(
        "SELECT sum(octet_length(normal)) AS n FROM fragments WHERE page=?",
      );
      let time = at,
        last = id,
        bytes = 0;
      let hits: Hit[] = [];
      // One ordered window can prove the answer for common input. For short
      // input there are no trigrams, so continue the same scan in small batches.
      for (;;) {
        check(cancel);
        const rows = slice.all(time, time, last) as Row[];
        for (const page of rows) {
          check(cancel);
          if (pattern && (bytes += Number(weight.get(page.id)!.n)) > recentBudget) break;
          const hit = match(text, page, query);
          if (hit) hits.push(hit);
          if (hits.length === lookahead) break;
        }
        if (pattern || rows.length < 100 || hits.length === lookahead) break;
        time = rows.at(-1)!.editedAt;
        last = rows.at(-1)!.id;
      }

      if (pattern && hits.length < lookahead) {
        check(cancel);
        const rows = db.prepare(indexedSql).all(pattern, query, at, at, id, lookahead) as Row[];
        check(cancel);
        hits = rows.map((page) => match(text, page, query)!);
      }
      const end = hits[batchSize - 1];
      return {
        rows: hits.slice(0, batchSize),
        after:
          hits.length > batchSize && end
            ? cursor(db, scope, { sequence, at: end.editedAt, id: end.id })
            : null,
      };
    },
    "read",
  );
}
