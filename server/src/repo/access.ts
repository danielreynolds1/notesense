import type { Author } from "../../../web/src/repository/protocol";
import { check } from "./contract";
import { meta, type Store } from "./store";

// Constructed exclusively by the service after a complete directory lookup.
// A queued worker can see sign-out and expiry without retaining a credential.
export type Viewer = {
  author: Author;
  tenant: string;
  groups: string[];
  context: string;
  cursorKey: string;
  validUntil: number;
  revoked: Int32Array;
};
export function activeViewer(db: Store, viewer: Viewer) {
  check(
    viewer.tenant === meta(db).tenant &&
      viewer.validUntil > Date.now() &&
      !Atomics.load(viewer.revoked, 0),
    "sign_in",
  );
}
export const allowed = `EXISTS (SELECT 1 FROM grants g WHERE g.analysis=p.analysis
 AND g.groupId IN (SELECT value FROM json_each($groups)))`;
export function permitted(db: Store, v: Viewer, page: string) {
  activeViewer(db, v);
  const row = db
    .prepare("SELECT p.analysis FROM pages p WHERE p.id=$page AND " + allowed)
    .get({ $page: page, $groups: JSON.stringify(v.groups) });
  check(row, "missing");
  return String(row.analysis);
}
