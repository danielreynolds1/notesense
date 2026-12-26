import { transaction, type Db } from "./database";
import { cursor, highWater, resume } from "./cursors";
import type { Feed, Head, Listing } from "../../web/src/sync/protocol";
import { ensure } from "./contract";

const columns = "id,title,version,generation,sequence,editedAt,expiresAt";
export function list(db: Db, state: "active" | "trash", after?: string, limit = 500): Listing {
  return transaction(
    db,
    () => {
      const high = highWater(db);
      const key = after === undefined ? undefined : resume(db, state, after);
      const sequence = key?.sequence ?? high;
      ensure(sequence <= high, "cursor");
      const rows = db
        .prepare(`SELECT ${columns} FROM pages WHERE expiresAt IS ${state === "trash" ? "NOT" : ""} NULL
     AND sequence<=? AND (editedAt<? OR (editedAt=? AND id>?))
     ORDER BY editedAt DESC,id LIMIT ?`)
        .all(
          sequence,
          key?.at ?? Number.MAX_SAFE_INTEGER,
          key?.at ?? Number.MAX_SAFE_INTEGER,
          key?.id ?? "",
          limit + 1,
        ) as Head[];
      const last = rows[limit - 1];
      return {
        rows: rows.slice(0, limit),
        changes: cursor(db, "changes", { sequence }),
        after:
          rows.length > limit && last
            ? cursor(db, state, { sequence, at: last.editedAt, id: last.id })
            : null,
      };
    },
    "read",
  );
}

export function changes(db: Db, after: string, limit = 500): Feed {
  return transaction(
    db,
    () => {
      const { sequence } = resume(db, "changes", after);
      const high = highWater(db);
      ensure(sequence <= high, "cursor");
      // A page's latest generation subsumes any earlier events since the cursor.
      // A page changing after this snapshot will be returned by the next pull.
      const updated = db
        .prepare(`SELECT ${columns} FROM pages WHERE sequence>? ORDER BY sequence LIMIT ?`)
        .all(sequence, limit + 1) as Head[];
      const expired = db
        .prepare(
          "SELECT id,sequence,generation FROM retired WHERE sequence>? ORDER BY sequence LIMIT ?",
        )
        .all(sequence, limit + 1)
        .map((row) => ({
          id: String(row.id),
          sequence: Number(row.sequence),
          generation: Number(row.generation),
          retired: true as const,
        }));
      const combined = [...updated, ...expired].sort((a, b) => a.sequence - b.sequence);
      const rows = combined.slice(0, limit);
      const more = combined.length > limit;
      return {
        rows,
        more,
        after: cursor(db, "changes", { sequence: more ? rows.at(-1)!.sequence : high }),
      };
    },
    "read",
  );
}
