import { timedSearch, type Candidates } from "./search";
import { annotate } from "./edits";
import type { Viewer } from "./access";
import type { Commit, Query } from "../../../web/src/repository/protocol";
import { publish, type Approval, type Staged } from "./reports";
import { inspect, replaceGrants, type Operator, type Replacement } from "./operators";
import { list, changes, readItems, readResource, pageView } from "./views";
import { meta, one, type Store } from "./store";
export type Settings = {
  database: string;
  tenant: string;
  history: string;
  candidates?: Candidates;
  readOnly?: boolean;
};
export function operations(settings: Settings) {
  return {
    read: {
      timedSearch: (db: Store, viewer: Viewer, query: Query, cancel: Int32Array, start: number) =>
        timedSearch(db, viewer, query, cancel, start, settings.candidates),
      list,
      inspect,
      changes,
      readItems,
      readResource,
      pageView,
      status: async (db: Store) => ({
        epoch: (await meta(db)).epoch,
        queryOnly: (await one(db, "SHOW transaction_read_only"))?.transaction_read_only === "on",
      }),
    },
    write: {
      annotate: (db: Store, viewer: Viewer, page: string, body: Commit) =>
        annotate(db, settings.history, viewer, page, body),
      publish: (db: Store, who: Operator, confirmation: Approval, staged: Staged | undefined) =>
        publish(db, settings.history, who, confirmation, staged),
      replaceGrants: (db: Store, who: Operator, request: Replacement) =>
        replaceGrants(db, settings.history, who, request),
      ready: async (db: Store) => (await meta(db)).position,
    },
  };
}
