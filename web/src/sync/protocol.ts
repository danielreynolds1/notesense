import type { DocumentRevision, Illustration, Source } from "../model/background";
import type { NoteLayer } from "../model/page";
import type { PageDocument, StoredItem } from "../storage/document";

export const api = "/api/v1";
export const chunkBytes = 256 * 1024;
export const recoveryMs = 720 * 60 * 60 * 1000;
export const batchSize = 20;

export type Account = {
  owner: string;
  label: string;
  context: string;
  csrf: string;
  epoch: string;
};
export type SessionInfo = { signIn: boolean; account: Account | null };
export type Action = "create" | "update" | "trash" | "restore";
export type Command = {
  action: Action;
  id: string;
  mutation: string;
  epoch: string;
  base: string | null;
};
export type Result = {
  id: string;
  mutation: string;
  version: string;
  sequence: number;
  generation: number;
  editedAt: number;
  expiresAt: number | null;
};
export type Head = Omit<Result, "mutation"> & { title: string };
export type Change = Head | { id: string; sequence: number; retired: true; generation: number };
export type Listing = { rows: Head[]; after: string | null; changes: string };
export type Feed = { rows: Change[]; after: string; more: boolean };

export type ObjectRef = { id: string; bytes: number; digest: string };
export type Upload = ObjectRef & {
  page: string;
  edition: string;
  kind: "source" | "layout" | "image";
};
export type Progress = { parts: number[]; complete: boolean };
export type Edition = Pick<DocumentRevision, "id" | "warnings"> & {
  source: Omit<Source, "bytes"> & { file: ObjectRef };
  layout: ObjectRef;
  assets: readonly (Omit<Illustration, "bytes"> & { file: ObjectRef })[];
};
export type ItemRef = readonly [item: string, mutation: string];
export type Manifest = PageDocument<ItemRef, readonly Edition[]>;
export type LayerInfo = Omit<NoteLayer, "items" | "id">;
// Item payloads are scoped to one layer. Order replaces a full sequence only
// for a reorder. Ordinary inserts are positions in the resulting layer.
export type LayerPatch = {
  id: string;
  info?: LayerInfo;
  remove?: string[];
  put?: StoredItem[];
  insert?: [at: number, id: string][];
  order?: string[];
};
export type Patch = {
  formatVersion: 1 | 2;
  title?: string;
  layers: LayerPatch[];
  order?: string[];
  append?: Edition[];
};
export type Publication = { command: Command; patch: Patch | null };
export type ItemRequest = { version: string; items: [layer: string, id: string][] };
export type Payloads = [layer: string, item: StoredItem][];
export type RemotePage = { head: Head; manifest: Manifest; items: Payloads };
export type SearchQuery = { query: string; after?: string };
export type Hit = Pick<Head, "id" | "title" | "editedAt" | "version"> & {
  field: "title" | "note" | "worksheet";
  excerpt: string;
  edition?: string;
};
export type Matches = { rows: Hit[]; after: string | null };

export const statuses = {
  sign_in: 401,
  forbidden: 403,
  missing: 404,
  stale: 412,
  replay: 409,
  epoch: 409,
  cursor: 409,
  incomplete: 409,
  retired: 409,
  invalid: 422,
  unsupported: 422,
  precondition: 428,
  quota: 413,
  busy: 503,
  unavailable: 503,
} as const;
export type ErrorCode = keyof typeof statuses;
export class ServiceError extends Error {
  constructor(readonly code: ErrorCode) {
    super(code);
  }
}

export function preconditions(command: Command): Record<string, string> {
  return {
    "x-mutation": command.mutation,
    "x-epoch": command.epoch,
    ...(command.base === null
      ? { "if-none-match": "*" }
      : { "if-match": '"' + command.base + '"' }),
  };
}
