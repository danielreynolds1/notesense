import { Worker } from "node:worker_threads";
import { RepositoryError, type ErrorCode } from "../../../web/src/repository/protocol";
import type { Job, Operations, Settings } from "./operations";
import { reconcile } from "./journal";
import { openStore } from "./store";
import { check } from "./contract";

type Scope = keyof Operations;
type Work = { job: Job; resolve: (value: unknown) => void; reject: (error: Error) => void };
type Slot = { worker: Worker; work?: Work };
type Tail<T> = T extends (db: never, ...args: infer P) => unknown ? P : never;
type Result<T> = T extends (...args: never[]) => infer R ? Awaited<R> : never;

// One FIFO per workload. A saturated catalogue must not starve the writer.
class Queue {
  private readonly slots = new Set<Slot>();
  private readonly pending: Work[] = [];
  private closed = false;
  constructor(
    private settings: Settings,
    private scope: Scope,
    private workers: number,
    private capacity: number,
  ) {}
  submit<T>(job: Job): Promise<T> {
    if (this.closed || this.pending.length >= this.capacity)
      return Promise.reject(new RepositoryError("busy"));
    return new Promise<unknown>((resolve, reject) => {
      this.pending.push({ job, resolve, reject });
      this.dispatch();
    }) as Promise<T>;
  }
  private spawn() {
    const worker = new Worker(new URL("../src/repository.worker.js", import.meta.url), {
      workerData: { settings: this.settings, scope: this.scope },
    });
    const slot: Slot = { worker };
    this.slots.add(slot);
    worker.on("message", ({ code, result }: { code?: ErrorCode; result?: unknown }) => {
      if (code) slot.work?.reject(new RepositoryError(code));
      else slot.work?.resolve(result);
      delete slot.work;
      this.dispatch();
    });
    worker.once("error", () => void worker.terminate());
    worker.once("exit", () => {
      this.slots.delete(slot);
      slot.work?.reject(new RepositoryError("unavailable"));
      this.dispatch();
    });
    return slot;
  }
  private dispatch() {
    if (this.closed) return;
    while (this.pending.length) {
      let slot = [...this.slots].find((s) => !s.work);
      if (!slot) {
        if (this.slots.size >= this.workers) return;
        slot = this.spawn();
      }
      const work = this.pending.shift()!;
      slot.work = work;
      slot.worker.postMessage(work.job);
    }
  }
  async close() {
    this.closed = true;
    for (const work of this.pending.splice(0)) work.reject(new RepositoryError("unavailable"));
    // A close message follows the in-flight transaction on each worker.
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
export class RepositoryPool {
  private readonly reads: Queue;
  private readonly writes: Queue;
  readonly epoch: string;
  constructor(
    readonly settings: Settings,
    workers = 4,
  ) {
    check(Number.isInteger(workers) && workers >= 2 && workers <= 16);
    const db = openStore(settings.root, settings.tenant, settings.readOnly ? "read" : "init");
    try {
      reconcile(db, settings.history, settings.readOnly);
      this.epoch = String(db.prepare("SELECT epoch FROM repository").get()!.epoch);
    } finally {
      db.close();
    }
    this.reads = new Queue(settings, "read", workers - 1, 128);
    this.writes = new Queue(settings, "write", 1, 24);
  }
  read<K extends keyof Operations["read"]>(action: K, ...args: Tail<Operations["read"][K]>) {
    return this.reads.submit<Result<Operations["read"][K]>>({ action, args });
  }
  write<K extends keyof Operations["write"]>(action: K, ...args: Tail<Operations["write"][K]>) {
    if (this.settings.readOnly) return Promise.reject(new RepositoryError("unavailable"));
    return this.writes.submit<Result<Operations["write"][K]>>({ action, args });
  }
  async close() {
    await Promise.all([this.reads.close(), this.writes.close()]);
  }
}
