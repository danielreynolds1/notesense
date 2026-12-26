import type { Library, Row } from "../library/library";
import type { Client } from "./client";
import { fold } from "./fold";
import { batchSize, type Hit, type Matches } from "./protocol";

export type ResultRow = Row & { match?: Hit; pending?: boolean };
export const orderPages = (a: Row, b: Row) =>
  b.editedAt - a.editedAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function localChanges(library: Library) {
  const sync = library.remote;
  const ids = new Set<string>([
    ...(sync?.changing ?? []),
    ...(sync?.queues.keys() ?? []),
    ...(sync?.conflicts.keys() ?? []),
  ]);
  for (const session of library.sessions.values()) if (session.dirty) ids.add(session.id);
  const rows: ResultRow[] = [];
  for (const id of ids) {
    const entry = library.catalogue.get(id);
    const session = library.sessions.get(id);
    if (entry?.deletedAt != null || sync?.removed(id)) continue;
    const row = session?.dirty ? session : entry;
    if (row) rows.push({ id, title: row.title, editedAt: row.editedAt, pending: true });
  }
  return { ids, rows: rows.sort(orderPages) };
}

function validate(hit: Hit) {
  if (
    typeof hit.id !== "string" ||
    !/^[a-zA-Z0-9_-]{1,256}$/.test(hit.id) ||
    typeof hit.title !== "string" ||
    !hit.title.trim() ||
    typeof hit.version !== "string" ||
    !hit.version ||
    !Number.isSafeInteger(hit.editedAt) ||
    typeof hit.excerpt !== "string" ||
    !["title", "note", "worksheet"].includes(hit.field) ||
    (hit.field === "worksheet" && (typeof hit.edition !== "string" || !hit.edition))
  )
    throw new Error("Invalid search result.");
}

// Merge two sorted streams. An unpublished local ID always shadows its
// server row, even when the new title does not match. Keep unused rows for
// the next window and request another server batch only when necessary.
export class PageSearch {
  private local: ResultRow[];
  private offset = 0;
  private buffer: ResultRow[] = [];
  private after: string | undefined | null;
  private seen: Set<string>;
  private last: Hit | undefined;

  constructor(
    private client: Client,
    private query: string,
    changes: ReturnType<typeof localChanges>,
    private signal: AbortSignal,
  ) {
    this.seen = new Set(changes.ids);
    const term = fold(query);
    this.local = changes.rows.filter((row) => fold(row.title).includes(term));
  }
  private async fill() {
    while (!this.buffer.length && this.after !== null) {
      this.signal.throwIfAborted();
      const batch = await this.client.request<Matches>("/search", {
        method: "POST",
        signal: this.signal,
        json: { query: this.query, ...(this.after && { after: this.after }) },
      });
      this.signal.throwIfAborted();
      if (
        !Array.isArray(batch.rows) ||
        batch.rows.length > batchSize ||
        (batch.after !== null &&
          (!batch.rows.length ||
            typeof batch.after !== "string" ||
            !batch.after ||
            batch.after === this.after))
      )
        throw new Error("Invalid continuation.");
      for (const hit of batch.rows) {
        validate(hit);
        if (this.last && orderPages(this.last, hit) >= 0) throw new Error("Invalid result order.");
        this.last = hit;
        if (this.seen.has(hit.id)) continue;
        this.seen.add(hit.id);
        this.buffer.push({ id: hit.id, title: hit.title, editedAt: hit.editedAt, match: hit });
      }
      this.after = batch.after;
    }
  }
  async next() {
    const rows: ResultRow[] = [];
    while (rows.length < batchSize) {
      await this.fill();
      const local = this.local[this.offset],
        head = this.buffer[0];
      if (local && (!head || orderPages(local, head) < 0)) {
        rows.push(local);
        this.offset++;
      } else if (head) rows.push(this.buffer.shift()!);
      else break;
    }
    return {
      rows,
      more: this.offset < this.local.length || this.buffer.length > 0 || this.after !== null,
    };
  }
}
