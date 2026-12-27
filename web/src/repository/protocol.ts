import type { StoredItem } from "../storage/document";

// A repository view may omit entire layers. It is never a saveable PageDocument.
export const api = "/api/v2";
export const batchSize = 20;
export type Audience = "shared" | "private";
export type Author = { id: string; name: string };
export type Session = {
  author: Author;
  context: string;
  csrf: string;
  epoch: string;
};
export type Access = { enabled: boolean; session: Session | null };
export type FileRef = { id: string; digest: string; bytes: number };
export type Revision = {
  id: string;
  ordinal: number;
  layout: FileRef;
  images: (FileRef & { width: number; height: number })[];
};
export type ItemRef = [id: string, version: string];
export type LayerView = {
  id: string;
  name: string;
  author: Author;
  audience: Audience;
  version: string;
  items: ItemRef[];
  // Present only on refresh. Retain this prefix of the supplied layer version.
  retain?: number | "all";
};
export type Head = {
  id: string;
  analysis: string;
  title: string;
  editedAt: number;
  version: string;
  latest: string;
};
export type PageView = Head & { revisions: Revision[]; layers: LayerView[] };
export type Refresh = { version: string; layers: [id: string, version: string][] };
export type Items = { version: string; items: [layer: string, item: string][] };
export type Payloads = [layer: string, item: StoredItem][];
export type Hit = Head & { field: "title" | "note" | "report"; excerpt: string; revision?: string };
export type Listing<T = Head> = { rows: T[]; after: string | null };
export type Query = { query: string; after?: string };
export type LayerEdit =
  | { kind: "create"; id: string; name: string; audience: Audience }
  | { kind: "rename"; id: string; base: string; name: string }
  | { kind: "remove" | "restore"; id: string; base: string }
  | {
      kind: "items";
      id: string;
      base: string;
      remove: string[];
      put: [index: number, item: StoredItem][];
    };
export type Commit = { format: 2; epoch: string; mutation: string; edits: LayerEdit[] };
export type Outcome = { mutation: string; versions: [layer: string, version: string][] };
export const errors = {
  invalid: 400,
  unsupported: 400,
  sign_in: 401,
  forbidden: 403,
  missing: 404,
  stale: 409,
  epoch: 409,
  replay: 409,
  cursor: 409,
  busy: 503,
  unavailable: 503,
};
export type ErrorCode = keyof typeof errors;
export class RepositoryError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}
