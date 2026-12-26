import type { Library } from "../library/library";
import { request, transact } from "../storage/database";
import { AccountView } from "./view";
import type { Client } from "./client";
import { lead, LostLease } from "./leader";
import { ServiceError } from "./protocol";
import { pull, sameHead, type Known } from "./pull";
import { deliver } from "./push";
import { pending, type Guard } from "./queue";
import { competing, protect } from "./protect";
import { refreshPage } from "./open";

const retryable = (error: unknown) =>
  !(error instanceof ServiceError) || ["busy", "unavailable", "incomplete"].includes(error.code);
export const retryDelay = (attempt: number) => Math.min(30000, 1000 * 2 ** Math.min(5, attempt));

export class AccountSync extends AccountView {
  client: Client | null = null;
  private ready?: Promise<void>;
  private running = false;
  private rerun = false;
  private stopped = false;
  private round = new AbortController();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private poll: ReturnType<typeof setInterval>;
  private attempt = 0;
  private channel: BroadcastChannel | undefined;
  private opening = new Set<string>();

  constructor(library: Library) {
    super(library);
    if (typeof BroadcastChannel !== "undefined") {
      this.channel = new BroadcastChannel("notesense-sync-" + library.owner);
      this.channel.onmessage = (event) => {
        if (this.stopped) return;
        void this.fromTab(event.data).catch(() => this.wake());
      };
    }
    this.poll = setInterval(() => {
      if (!document.hidden) this.wake();
    }, 15000);
  }
  load() {
    return (this.ready ??= this.library.prepare().then(async () => {
      if (this.library.store) await this.reload();
    }));
  }
  connect(client: Client | null) {
    if (this.stopped) return;
    if (this.client !== client) {
      this.round.abort();
      this.round = new AbortController();
      this.client = client;
      this.attempt = 0;
      this.invalidate();
    }
    void this.load()
      .then(() => this.wake())
      .catch(() => this.failed());
  }
  stop() {
    this.stopped = true;
    this.round.abort();
    clearInterval(this.poll);
    clearTimeout(this.timer);
    this.channel?.close();
  }
  local(id: string) {
    if (this.stopped) return;
    this.changing.add(id);
    this.invalidate();
    void this.read(id)
      .then(() => {
        this.channel?.postMessage(id);
        this.wake();
      })
      .catch(() => this.failed());
  }
  private async fromTab(id: string | null) {
    await this.load();
    if (id) await this.read(id);
    else await this.reload();
    await this.library.refresh();
    if (id && this.queues.has(id)) this.wake();
    else await this.updateActive();
  }
  observe(id: string) {
    if (this.stopped) return;
    void this.read(id)
      .then(() => {
        if (this.active(id)?.version !== this.confirmed.get(id)?.version) this.wake();
      })
      .catch(() => this.failed());
  }
  async open(id: string, valid: () => boolean) {
    await this.load();
    this.opening.add(id);
    try {
      return await refreshPage(this, this.client, id, valid);
    } finally {
      this.opening.delete(id);
    }
  }
  private async updateActive() {
    const active = this.library.active;
    if (!active?.base || !active.rights || !this.active(active.id) || this.opening.has(active.id))
      return;
    await refreshPage(this, this.client, active.id, this.library.visitGuard(), true);
  }
  wake(delay = 0) {
    if (this.stopped || !this.client?.current()) return;
    if (this.running) {
      this.rerun = true;
      return;
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.run(), delay);
  }
  retry() {
    this.failures.clear();
    this.error = "";
    this.attempt = 0;
    this.wake();
    this.library.changed();
  }
  private failed() {
    if (!this.stopped) {
      this.error = "Could not sync. Your local saves stay on this device.";
      this.library.changed();
    }
  }
  private async collect(client: Client, guard: Guard) {
    let changed = false;
    await pull(this.db, client, guard, this.library.nextId, (rows) => {
      if (rows.length) changed = true;
      for (const row of rows) this.heads.set(row.id, row);
    });
    this.error = "";
    if (changed) {
      this.invalidate();
      this.channel?.postMessage(null);
    }
  }
  private async conflict(client: Client, id: string, guard: Guard, epoch: boolean) {
    const queue = await transact(this.db, ["pending"], "readonly", (table) => pending(table, id));
    const conflict = await protect(
      this.db,
      id,
      epoch ? "epoch" : queue?.operations[0]?.kind === "save" ? "edit" : "removal",
      client.account.epoch,
      this.library.nextId(),
      guard,
    );
    await this.read(id);
    await this.collect(client, guard);
    const head: Known = this.heads.get(id) ?? {
      id,
      retired: true,
      generation: 1,
      sequence: 0,
      absent: true,
    };
    if (!this.heads.has(id)) {
      await transact(this.db, ["heads", "sync"], "readwrite", async (table) => {
        await guard(table);
        if (!(await request(table("heads").getKey(id)))) table("heads").put(head, id);
      });
      this.heads.set(id, head);
    }
    await competing(this.db, client, conflict, head, guard);
    await this.read(id);
    this.channel?.postMessage(id);
  }
  private async send(client: Client, id: string, guard: Guard) {
    this.sending.add(id);
    this.library.changed();
    try {
      for (let i = 0; i < 8; i++) {
        const conflict = this.conflicts.get(id);
        if (conflict) {
          const known = this.heads.get(id);
          if (
            !conflict.ready ||
            conflict.epoch !== client.account.epoch ||
            !sameHead(conflict.server, known)
          )
            await this.conflict(client, id, guard, conflict.reason === "epoch");
          break;
        }
        try {
          const sent = await deliver(this.db, client, id, this.library.nextId, guard);
          await this.read(id);
          this.channel?.postMessage(id);
          if (!sent || !this.queues.has(id)) break;
          if (i === 7) this.rerun = true;
        } catch (error) {
          if (
            error instanceof ServiceError &&
            ["stale", "missing", "retired", "epoch", "replay"].includes(error.code)
          ) {
            await this.conflict(client, id, guard, error.code === "epoch");
            break;
          }
          throw error;
        }
      }
      this.failures.delete(id);
      return false;
    } catch (error) {
      if (client.current() && !(error instanceof LostLease))
        this.failures.set(
          id,
          error instanceof ServiceError && ["invalid", "unsupported"].includes(error.code)
            ? "The service could not validate this page. Check for an editor update."
            : "Could not sync this page. Retry.",
        );
      return retryable(error);
    } finally {
      this.sending.delete(id);
      this.library.changed();
    }
  }
  private async run() {
    const { client, round } = this;
    if (!client?.current() || this.stopped || this.running) return;
    this.running = true;
    this.rerun = false;
    this.loading = true;
    this.library.changed();
    let retry = false;
    try {
      await this.load();
      const acquired = await lead(
        this.db,
        this.library.nextId(),
        () => client.current(),
        async (guard) => {
          await this.collect(client, guard);
          const keys = await transact(
            this.db,
            ["pending", "conflicts"],
            "readonly",
            async (table) =>
              new Set([
                ...(await request(table("pending").getAllKeys())),
                ...(await request(table("conflicts").getAllKeys())),
              ]),
          );
          for (const id of keys) {
            if (typeof id !== "string") continue;
            if (await this.send(client, id, guard)) retry = true;
            if (!client.current()) return;
          }
        },
        round.signal,
      );
      if (!acquired) retry = true;
      if (client.current()) await this.updateActive();
      if (!retry) this.attempt = 0;
    } catch (error) {
      if (client.current() && !round.signal.aborted) {
        this.failed();
        retry = retryable(error);
      }
    } finally {
      this.loading = false;
      this.running = false;
      this.library.changed();
      if (this.rerun) this.wake();
      else if (retry) this.wake(retryDelay(this.attempt++));
    }
  }
}
