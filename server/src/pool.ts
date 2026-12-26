import { Worker } from "node:worker_threads";
import { ServiceError, type ErrorCode } from "../../web/src/sync/protocol";
import type { Operations, Job } from "./operations";
import type { Db } from "./database";

type Args<F> = F extends (db: Db, ...args: infer P) => unknown ? P : never;
type Work = { job: Job; resolve: (value: unknown) => void; reject: (err: Error) => void };
type Slot = { worker: Worker; work?: Work };
type Reply = { result?: unknown; code?: ErrorCode };

export class Pool {
  private readonly slots = new Set<Slot>();
  private readonly queue: Work[] = [];
  private readonly writing = new Set<string>();
  private closed = false;

  constructor(
    private readonly root: string,
    readonly limit = 4,
    private readonly idleMs = 60_000,
  ) {
    if (!Number.isInteger(limit) || limit < 2 || limit > 16)
      throw new RangeError("Set 2 to 16 SQLite workers");
  }

  control<K extends keyof Operations["control"]>(
    action: K,
    ...args: Args<Operations["control"][K]>
  ) {
    return this.run<Awaited<ReturnType<Operations["control"][K]>>>({
      scope: "control",
      owner: "",
      action,
      args,
    });
  }
  read<K extends keyof Operations["read"]>(
    owner: string,
    action: K,
    ...args: Args<Operations["read"][K]>
  ) {
    return this.run<Awaited<ReturnType<Operations["read"][K]>>>({
      scope: "read",
      owner,
      action,
      args,
    });
  }
  write<K extends keyof Operations["write"]>(
    owner: string,
    action: K,
    ...args: Args<Operations["write"][K]>
  ) {
    return this.run<Awaited<ReturnType<Operations["write"][K]>>>({
      scope: "write",
      owner,
      action,
      args,
    });
  }

  private run<T>(job: Job): Promise<T> {
    if (
      this.closed ||
      this.queue.length >= 128 ||
      (job.scope === "write" &&
        this.queue.filter(
          ({ job: queued }) => queued.scope === "write" && queued.owner === job.owner,
        ).length >= 24)
    )
      return Promise.reject(new ServiceError("busy"));
    return new Promise<unknown>((resolve, reject) => {
      this.queue.push({ job, resolve, reject });
      this.dispatch();
    }) as Promise<T>;
  }

  private spawn() {
    const worker = new Worker(new URL("../src/sqlite.worker.js", import.meta.url), {
      workerData: { root: this.root, idleMs: this.idleMs },
    });
    const slot: Slot = { worker };
    this.slots.add(slot);
    worker.on("message", (reply: Reply) => this.finish(slot, reply));
    worker.once("error", () => void worker.terminate());
    worker.on("exit", () => {
      this.slots.delete(slot);
      if (slot.work) this.finish(slot, { code: "unavailable" });
    });
    return slot;
  }
  private finish(slot: Slot, reply: Reply) {
    const { job, resolve, reject } = slot.work!;
    delete slot.work;
    if (job.scope !== "read") this.writing.delete(job.owner);
    if (reply.code) reject(new ServiceError(reply.code));
    else resolve(reply.result);
    this.dispatch();
  }
  private dispatch() {
    while (!this.closed && this.queue.length) {
      const index = this.queue.findIndex(
        ({ job }) => job.scope === "read" || !this.writing.has(job.owner),
      );
      if (index === -1) return;
      let slot = [...this.slots].find((s) => !s.work);
      if (!slot) {
        if (this.slots.size === this.limit) return;
        slot = this.spawn();
      }
      const work = this.queue.splice(index, 1)[0]!;
      slot.work = work;
      if (work.job.scope !== "read") this.writing.add(work.job.owner);
      slot.worker.postMessage(work.job);
    }
  }
  async close() {
    this.closed = true;
    for (const w of this.queue.splice(0)) w.reject(new ServiceError("busy"));
    await Promise.all(
      [...this.slots].map(
        ({ worker }) =>
          new Promise<void>((resolve) => {
            worker.once("exit", () => resolve());
            worker.postMessage(null);
          }),
      ),
    );
  }
}
