import { randomUUID } from "node:crypto";
import { check, id } from "./contract";
import { atomic, meta, type Store } from "./store";
import { commit } from "./journal";
import { objectId } from "./directory";

export type Operator = { actor: string; tenant: string; publish: boolean; grants: boolean };
export type Action = { analysis: string; epoch: string; mutation: string };
export type Replacement = Action & { expected: string; groups: string[] };
export function authorised(db: Store, who: Operator, role: "publish" | "grants") {
  check(who.tenant === meta(db).tenant && who[role], "forbidden");
}
export function audit(
  db: Store,
  who: Operator,
  operation: string,
  analysis: string,
  page: string | null,
) {
  db.prepare("INSERT INTO audit(actor,operation,analysis,page,accepted) VALUES(?,?,?,?,?)").run(
    who.actor,
    operation,
    analysis,
    page,
    Date.now(),
  );
}
export function inspect(db: Store, who: Operator, analysis: string) {
  return atomic(
    db,
    () => {
      authorised(db, who, who.grants ? "grants" : "publish");
      const expected = db.prepare("SELECT grantVersion FROM analyses WHERE id=?").get(analysis);
      const pages = db
        .prepare("SELECT id,title,latest FROM pages WHERE analysis=? ORDER BY id")
        .all(analysis);
      const groups = db
        .prepare("SELECT groupId FROM grants WHERE analysis=? ORDER BY groupId")
        .all(analysis)
        .map((r) => String(r.groupId));
      const log = db
        .prepare(
          "SELECT actor,operation,page,accepted,outcome FROM audit WHERE analysis=? ORDER BY id DESC LIMIT 100",
        )
        .all(analysis);
      return {
        analysis,
        epoch: meta(db).epoch,
        expected: expected ? String(expected.grantVersion) : null,
        groups,
        pages,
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
  const { epoch, mutation } = action;
  const key = {
    actor: who.actor,
    epoch: id(epoch),
    mutation: id(mutation),
    request: { operation: "grants", analysis, expected, groups },
  };
  return commit(
    db,
    history,
    key,
    () => authorised(db, who, "grants"),
    () => {
      const version = randomUUID();
      const result = db
        .prepare("UPDATE analyses SET grantVersion=? WHERE id=? AND grantVersion=?")
        .run(version, analysis, expected);
      check(result.changes === 1, "stale");
      db.prepare("DELETE FROM grants WHERE analysis=?").run(analysis);
      const insert = db.prepare("INSERT INTO grants VALUES(?,?)");
      for (const group of groups) insert.run(analysis, group);
      audit(db, who, "grants", analysis, null);
      return { analysis, version, groups };
    },
  );
}
