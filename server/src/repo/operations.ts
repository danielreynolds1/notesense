import { timedSearch } from "./search";
import { annotate } from "./edits";
import type { Viewer } from "./access";
import type { Commit } from "../../../web/src/repository/protocol";
import { publish, type Approval, type Staged } from "./reports";
import { inspect, replaceGrants, type Operator, type Replacement } from "./operators";
import { list, changes, readItems, readResource, pageView } from "./views";
import { meta, type Store } from "./store";
export type Settings = { root: string; tenant: string; history: string; readOnly?: boolean };
export function operations(settings: Settings) {
  return {
    read: {
      timedSearch,
      list,
      inspect,
      changes,
      readItems,
      readResource,
      pageView,
      status: (db: Store) => ({
        epoch: meta(db).epoch,
        queryOnly: db.prepare("PRAGMA query_only").get()?.query_only === 1,
      }),
    },
    write: {
      annotate: (db: Store, viewer: Viewer, page: string, body: Commit) =>
        annotate(db, settings.history, viewer, page, body),
      publish: (db: Store, who: Operator, confirmation: Approval, staged: Staged | undefined) =>
        publish(db, settings.history, who, confirmation, staged),
      replaceGrants: (db: Store, who: Operator, request: Replacement) =>
        replaceGrants(db, settings.history, who, request),
      ready: (db: Store) => meta(db).position,
    },
  };
}
export type Operations = ReturnType<typeof operations>;
export type Job = { action: string; args: unknown[] };
