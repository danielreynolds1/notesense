import { parentPort, workerData } from "node:worker_threads";
import { RepositoryError } from "../../web/src/repository/protocol";
import { operations, type Job, type Settings, type Operations } from "./repo/operations";
import { openStore, type Store } from "./repo/store";
import { check } from "./repo/contract";
const { scope, settings } = workerData as { scope: keyof Operations; settings: Settings };
const db = openStore(settings.root, settings.tenant, scope);
const methods = operations(settings)[scope];
async function run(job: Job | null) {
  if (job === null) {
    db.close();
    parentPort!.close();
    return;
  }
  try {
    check(Object.hasOwn(methods, job.action));
    const fn = methods[job.action as keyof typeof methods] as (
      db: Store,
      ...args: unknown[]
    ) => unknown;
    const result = await fn(db, ...job.args);
    parentPort!.postMessage({ result });
  } catch (e) {
    // SQLite and parser messages may include protected values.
    parentPort!.postMessage({ code: e instanceof RepositoryError ? e.code : "unavailable" });
  }
}
let tail = Promise.resolve();
parentPort!.on("message", (job: Job | null) => {
  tail = tail.then(() => run(job));
});
