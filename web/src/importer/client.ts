import type { DocumentRevision, Source } from "../model/background";

export const maxSourceBytes = 16 * 1024 * 1024;
export type Preview = { title: string; revision: DocumentRevision };
export type ImportReply = { preview: Preview } | { error: string };

export function formatOf(name: string): Source["format"] {
  if (/\.html?$/i.test(name)) return "html";
  if (/\.(?:md|markdown)$/i.test(name)) return "markdown";
  throw new Error("Choose an HTML or Markdown file (.html, .htm, .md or .markdown).");
}

export function checkSize(bytes: number) {
  if (!bytes) throw new Error("This document is empty.");
  if (bytes > maxSourceBytes) throw new Error("Choose a document up to 16 MiB.");
}

// Each attempt owns a worker. Termination also interrupts synchronous parsing
// and font shaping. The caller keeps the source so it can retry unchanged.
export async function prepareDocument(
  source: Source,
  signal: AbortSignal,
  start: () => Worker = () =>
    new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }),
): Promise<Preview> {
  signal.throwIfAborted();
  checkSize(source.bytes.length);
  const worker = start();
  const timeout = AbortSignal.timeout(30_000);
  const stop = AbortSignal.any([signal, timeout]);
  const cleanup = new AbortController();
  try {
    return await new Promise<Preview>((resolve, reject) => {
      const finish = (result: ImportReply) => {
        if ("error" in result) reject(new Error(result.error));
        else resolve(result.preview);
      };
      worker.onmessage = (event: MessageEvent<ImportReply>) => finish(event.data);
      worker.onerror = worker.onmessageerror = () =>
        finish({ error: "Document import failed. Try a smaller file or try again." });
      stop.addEventListener(
        "abort",
        () =>
          reject(
            signal.aborted
              ? signal.reason
              : new Error("Import exceeded 30 seconds. Try a smaller document."),
          ),
        { once: true, signal: cleanup.signal },
      );
      worker.postMessage(source);
    });
  } finally {
    cleanup.abort();
    worker.terminate();
  }
}
