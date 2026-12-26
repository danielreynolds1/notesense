import { Worker } from "node:worker_threads";
import type { DocumentRevision } from "../../web/src/model/background";
import { printed } from "../../web/src/importer/readable";
import { RepositoryError as ServiceError } from "../../web/src/repository/protocol";
import { check as ensure } from "./repo/contract";

export async function extract(
  revision: Pick<DocumentRevision, "layout" | "source">,
): Promise<string[]> {
  ensure(revision.layout.version === 1, "unsupported");
  const worker = new Worker(new URL("../src/parse.worker.js", import.meta.url), {
    workerData: { source: revision.source, records: printed(revision.layout) },
    resourceLimits: { maxOldGenerationSizeMb: 256 },
    env: {},
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    return await new Promise<string[]>((resolve, reject) => {
      const failed = () => reject(new ServiceError("invalid"));
      timer = setTimeout(failed, 30_000);
      worker.once("error", failed);
      worker.once("exit", failed);
      worker.once("message", (value: string[] | null) => (value ? resolve(value) : failed()));
    });
  } finally {
    clearTimeout(timer);
    await worker.terminate();
  }
}
