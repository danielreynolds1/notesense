import { workerData, parentPort } from "node:worker_threads";
import type { Source } from "../../web/src/model/background";
import { readable, type Printed } from "../../web/src/importer/readable";

// The converter has no DOM, resource loader, account handles or file paths.
// Only the approved character data and original byte string cross this boundary.
const { source, records } = workerData as { source: Source; records: Printed[] };
try {
  parentPort!.postMessage(readable(source, records));
} catch {
  parentPort!.postMessage(null);
}
