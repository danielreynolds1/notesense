import { parentPort, workerData } from "node:worker_threads";
import { ServiceError } from "../../web/src/sync/protocol";
import { openControl, openLibrary, type Db } from "./database";
import { operations, type Job } from "./operations";

const { root, idleMs } = workerData as { root: string; idleMs: number };
const api = operations(root);
const handles = new Map<string, { db: Db; used: number }>();

function evict(before: number) {
  for (const [key, entry] of handles) {
    if (entry.used > before && handles.size < 8) break;
    entry.db.close();
    handles.delete(key);
  }
}
let busy = false;
setInterval(() => {
  if (!busy) evict(Date.now() - idleMs);
}, idleMs).unref();

function connection({ owner, scope }: Job) {
  const key = scope + owner;
  const cached = handles.get(key);
  if (cached) handles.delete(key);
  else evict(Date.now() - idleMs);
  const db =
    cached?.db ?? (scope === "control" ? openControl(root) : openLibrary(root, owner, scope));
  handles.set(key, { db, used: Date.now() });
  return db;
}

async function execute(job: Job | null) {
  if (!job) {
    evict(Infinity);
    parentPort!.close();
    return;
  }
  try {
    busy = true;
    const db = connection(job);
    const methods = api[job.scope];
    const fn = methods[job.action as keyof typeof methods] as (
      db: Db,
      ...args: unknown[]
    ) => unknown;
    const result = await fn(db, ...job.args);
    parentPort!.postMessage({ result });
  } catch (error) {
    // Do not send raw database errors, which can contain private values.
    const code = error instanceof ServiceError ? error.code : "unavailable";
    parentPort!.postMessage({ code });
  } finally {
    busy = false;
  }
}
let tail = Promise.resolve();
parentPort!.on("message", (job: Job | null) => {
  tail = tail.then(() => execute(job));
});
