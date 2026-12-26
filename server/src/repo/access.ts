import type { Author } from "../../../web/src/repository/protocol";
import { check } from "./contract";
import { meta, one, type Store } from "./store";

// Constructed exclusively by the service after a complete directory lookup.
// A queued request can see sign-out and expiry without retaining a credential.
export type Viewer = {
  author: Author;
  tenant: string;
  groups: string[];
  context: string;
  cursorKey: string;
  validUntil: number;
  revoked: Int32Array;
};
export async function activeViewer(db: Store, viewer: Viewer) {
  const state = await meta(db);
  check(
    state.ready &&
      viewer.tenant === state.tenant &&
      viewer.validUntil > Date.now() &&
      !Atomics.load(viewer.revoked, 0),
    "sign_in",
  );
  return state;
}
// All access-aware queries bind the group array first. Use EXISTS even for
// readers with many matching grants, preserving one row per page.
export const allowed =
  "EXISTS(SELECT 1 FROM grants g WHERE g.analysis=p.analysis AND g.group_id=ANY($1::text[]))";
export async function permitted(db: Store, v: Viewer, page: string) {
  await activeViewer(db, v);
  const row = await one(
    db,
    "SELECT p.analysis FROM pages p WHERE p.id=$2 AND " + allowed,
    v.groups,
    page,
  );
  check(row, "missing");
  return String(row.analysis);
}
