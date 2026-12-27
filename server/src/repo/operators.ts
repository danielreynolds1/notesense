import { randomUUID } from "node:crypto";
import { check, id } from "./contract";
import { atomic, meta, one, rows, type Store } from "./store";
import { commit } from "./journal";
import { objectId } from "./directory";

export type Operator = { actor: string; tenant: string; publish: boolean; grants: boolean };
export type Replacement = {
  analysis: string;
  epoch: string;
  mutation: string;
  expected: string;
  groups: string[];
};
export async function authorised(db: Store, who: Operator, role: "publish" | "grants") {
  const state = await meta(db);
  check(state.tenant === who.tenant && who[role], "forbidden");
  return state;
}
export function audit(
  db: Store,
  who: Operator,
  operation: string,
  analysis: string,
  page: string | null,
) {
  return db.query(
    "INSERT INTO audit(actor,operation,analysis,page,accepted) VALUES($1,$2,$3,$4,$5)",
    [who.actor, operation, analysis, page, Date.now()],
  );
}
export function inspect(db: Store, who: Operator, analysis: string) {
  return atomic(
    db,
    async () => {
      const { epoch } = await authorised(db, who, who.grants ? "grants" : "publish");
      const expected = await one(db, "SELECT grant_version FROM analyses WHERE id=$1", analysis);
      const pages = await rows<{ id: string; title: string; latest: string }>(
        db,
        "SELECT id,title,latest FROM pages WHERE analysis=$1 ORDER BY id",
        analysis,
      );
      const groups = (
        await rows(db, "SELECT group_id FROM grants WHERE analysis=$1 ORDER BY group_id", analysis)
      ).map((r) => String(r.group_id));
      const log = await rows(
        db,
        "SELECT actor,operation,page,accepted,outcome FROM audit WHERE analysis=$1 ORDER BY id DESC LIMIT 100",
        analysis,
      );
      return {
        analysis,
        epoch,
        expected: expected ? String(expected.grant_version) : null,
        pages,
        groups,
        log,
      };
    },
    "read",
  );
}
export function replaceGrants(db: Store, history: string, who: Operator, action: Replacement) {
  const analysis = id(action.analysis),
    expected = id(action.expected);
  check(Array.isArray(action.groups) && action.groups.length <= 4096);
  const groups = [...new Set(action.groups.map(objectId))].sort();
  const key = {
    actor: who.actor,
    epoch: id(action.epoch),
    mutation: id(action.mutation),
    request: { operation: "grants", analysis, expected, groups },
  };
  return commit(
    db,
    history,
    key,
    () => authorised(db, who, "grants"),
    async () => {
      const version = randomUUID();
      const result = await db.query(
        "UPDATE analyses SET grant_version=$1 WHERE id=$2 AND grant_version=$3",
        [version, analysis, expected],
      );
      check(result.rowCount === 1, "stale");
      await db.query("DELETE FROM grants WHERE analysis=$1", [analysis]);
      await db.query("INSERT INTO grants SELECT $1,unnest($2::text[])", [analysis, groups]);
      await audit(db, who, "grants", analysis, null);
      return { analysis, version, groups };
    },
  );
}
