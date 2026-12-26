import type { Library, Row } from "../library/library";
import type { Entry } from "../storage/catalogue";
import { request, transact } from "../storage/database";
import { pending, readBase, type Pending } from "./queue";
import type { Known } from "./pull";
import type { Head } from "./protocol";

export type Conflict = {
  id: string;
  copyId: string;
  detectedAt: number;
  epoch: string;
  reason: "edit" | "epoch" | "removal";
  server?: Known;
  ready?: boolean;
};

export class AccountView {
  readonly trash = new Map<string, Head>();
  readonly heads = new Map<string, Known>();
  readonly confirmed = new Map<string, { version: string; writeId: string; epoch: string }>();
  readonly queues = new Map<string, Pending>();
  readonly changing = new Set<string>();
  readonly conflicts = new Map<string, Conflict>();
  readonly sending = new Set<string>();
  readonly failures = new Map<string, string>();
  readonly downloads = new Map<string, string>();
  generation = 0;
  loading = false;
  error = "";
  constructor(readonly library: Library) {}

  get db() {
    const db = this.library.store?.database;
    if (!db) throw new Error("Reconnect to local storage.");
    return db;
  }
  invalidate() {
    this.generation++;
    this.library.changed();
  }
  remember(head: Known) {
    this.heads.set(head.id, head);
    if ("retired" in head || head.expiresAt === null) this.trash.delete(head.id);
    else this.trash.set(head.id, head);
  }
  async reload() {
    const db = this.db;
    const { heads, queues, conflicts } = await transact(
      db,
      ["heads", "pending", "conflicts"],
      "readonly",
      async (table) => ({
        heads: await request<Known[]>(table("heads").getAll()),
        queues: await request<Pending[]>(table("pending").getAll()),
        conflicts: await request<Conflict[]>(table("conflicts").getAll()),
      }),
    );
    this.heads.clear();
    this.trash.clear();
    this.queues.clear();
    this.conflicts.clear();
    for (const head of heads) this.remember(head);
    for (const queue of queues) this.queues.set(queue.id, queue);
    for (const conflict of conflicts) this.conflicts.set(conflict.id, conflict);
    this.invalidate();
  }
  async read(id: string) {
    const { head, queue, conflict, base } = await transact(
      this.db,
      ["heads", "pending", "conflicts", "pins"],
      "readonly",
      async (table) => ({
        base: await readBase(table, id),
        head: await request<Known | undefined>(table("heads").get(id)),
        queue: await pending(table, id),
        conflict: await request<Conflict | undefined>(table("conflicts").get(id)),
      }),
    );
    if (base)
      this.confirmed.set(id, {
        version: base.head.version,
        writeId: base.writeId,
        epoch: base.epoch,
      });
    else this.confirmed.delete(id);
    if (head) this.remember(head);
    else {
      this.heads.delete(id);
      this.trash.delete(id);
    }
    if (queue) this.queues.set(id, queue);
    else this.queues.delete(id);
    if (conflict) this.conflicts.set(id, conflict);
    else this.conflicts.delete(id);
    this.changing.delete(id);
    this.invalidate();
  }
  waiting(id: string) {
    return (
      this.changing.has(id) ||
      this.queues.has(id) ||
      this.conflicts.has(id) ||
      !!this.library.sessions.get(id)?.dirty
    );
  }
  active(id: string): Head | undefined {
    const row = this.heads.get(id);
    return row && !("retired" in row) && row.expiresAt === null ? row : undefined;
  }
  removed(id: string) {
    const pending = this.queues.get(id);
    if (pending?.operations.some((op) => op.kind !== "save")) return true;
    if (this.waiting(id)) return false;
    return this.heads.has(id) && !this.active(id);
  }
  merge(rows: Map<string, Row>, local: Map<string, Entry>) {
    for (const [id, head] of this.heads) {
      if (this.removed(id)) {
        rows.delete(id);
        continue;
      }
      if (
        "retired" in head ||
        head.expiresAt !== null ||
        this.waiting(id) ||
        local.get(id)?.deletedAt != null
      )
        continue;
      rows.set(id, head);
    }
  }
}
