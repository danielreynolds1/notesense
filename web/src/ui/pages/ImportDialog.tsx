import { useId, useLayoutEffect, useRef, useState } from "react";
import { checkSize, formatOf, prepareDocument, type Preview } from "../../importer/client";
import type { ImportAttempt, ImportDestination, Library } from "../../library/library";
import { describe, type Session } from "../../library/session";
import { Disclosure } from "./AccountCopy";
import { useWorkspace } from "../workspace";
import { ActionButton } from "../ActionButton";
import { DocumentPreview } from "./DocumentPreview";
import { detail, identifiers } from "./status";

type Props = {
  library: Library;
  active: Session;
  destination: ImportDestination;
  cancel: () => void;
  accepted: () => void;
};

type Pending = { attempt: ImportAttempt; controller: AbortController };
type Review = { name: string; preview?: Preview; error?: string };

function stop(pending: Pending | null) {
  pending?.attempt.cancel();
  pending?.controller.abort();
}

function show(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  dialog.showModal();
  dialog.querySelector("input")?.focus();
  return () => dialog.close();
}

export function ImportDialog({ library, active, destination, cancel, accepted }: Props) {
  const workspace = useWorkspace();
  const [target] = useState(workspace?.access);
  const titleId = useId();
  const pending = useRef<Pending | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  useLayoutEffect(() => () => stop(pending.current), []);
  const { background } = active.state.page;
  const append = destination === "revision" && background.kind === "document";
  const preview = review?.preview;
  const stale = "The destination changed. Close this preview and try again.";

  async function choose(file: File) {
    stop(pending.current);
    const attempt = library.beginImport(destination);
    const { name } = file;
    if (!attempt) {
      setReview({ name, error: stale });
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = { controller, attempt };
    setReview({ name });
    try {
      const format = formatOf(name);
      checkSize(file.size);
      const bytes = new Uint8Array(await file.arrayBuffer());
      signal.throwIfAborted();
      if (!attempt.current()) throw new Error(stale);
      const preview = await prepareDocument({ name, format, bytes }, signal);
      signal.throwIfAborted();
      if (!attempt.current()) throw new Error(stale);
      setReview({ name, preview });
    } catch (error) {
      if (!signal.aborted) setReview({ name, error: describe(error) });
    }
  }

  function confirm() {
    if (!preview) return;
    if (
      (library.owner && target?.context !== workspace?.access?.context) ||
      !pending.current?.attempt.confirm(preview)
    ) {
      setReview({ name: preview.revision.source.name, error: stale });
      return;
    }
    accepted();
    // A new page focuses on mount. Appending keeps the current editor.
    if (append) {
      const visit = library.activation;
      requestAnimationFrame(() => {
        if (visit === library.activation)
          document
            .querySelector<HTMLElement>('[role="application"]')
            ?.focus({ preventScroll: true });
      });
    }
  }

  return (
    <dialog
      ref={show}
      aria-labelledby={titleId}
      className="m-auto max-h-[94dvh] w-[calc(100%-1.5rem)] max-w-4xl overflow-y-auto rounded-2xl border border-line bg-panel text-sm whitespace-normal text-ink shadow-xl backdrop:bg-ink/35"
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        event.stopPropagation();
        cancel();
      }}
    >
      <div
        className={`flex flex-col gap-2 p-5 wrap-anywhere stacked:p-3 ${preview ? "h-[88dvh]" : ""}`}
      >
        <h3 id={titleId} className="text-lg font-semibold">
          {append ? "Import background revision" : "Import document"}
        </h3>
        <div className="max-h-[18dvh] shrink-0 overflow-y-auto text-readout">
          {append ? (
            <>
              <p>
                <strong>{active.title}</strong> · {detail(active, identifiers(library.rows()))}
              </p>
              <p>
                Revision {background.revisions.length + 1} · All revisions use the same notes. Edits
                appear on every revision. The page title stays the same.
              </p>
            </>
          ) : (
            <p>
              {preview ? (
                <>
                  New page · <strong>{preview.title}</strong>
                </>
              ) : (
                "Create a separate page with its own notes."
              )}
            </p>
          )}
          <p className="text-xs leading-5 text-muted">
            One UTF-8 HTML or Markdown file, up to 16 MiB. The original file is saved in this
            browser.
          </p>
        </div>
        <label className="relative inline-flex min-h-10 shrink-0 cursor-pointer items-center justify-center self-start rounded-lg border border-selection-line bg-selection px-3 font-medium text-selection-ink focus-within:outline-2 focus-within:outline-accent">
          {review ? "Choose another file" : "Choose file"}
          <input
            type="file"
            aria-label="Document file"
            accept=".html,.htm,.md,.markdown"
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            onChange={(e) => {
              const file = e.currentTarget.files?.[0];
              e.currentTarget.value = "";
              if (file) void choose(file);
            }}
          />
        </label>
        <div
          aria-live="polite"
          aria-atomic="true"
          className="max-h-[12dvh] shrink-0 overflow-y-auto text-sm"
        >
          {review && (
            <p>
              {review.name} ·{" "}
              {review.error ? (
                <span className="text-red-800">{review.error}</span>
              ) : preview ? (
                <>
                  Preview ready
                  {preview.revision.warnings.length > 0 && (
                    <span className="sr-only">
                      {" "}
                      · {preview.revision.warnings.length} import warnings
                    </span>
                  )}
                </>
              ) : (
                "Preparing preview…"
              )}
            </p>
          )}
        </div>
        {preview && (
          <>
            {!!preview.revision.warnings.length && (
              <section
                aria-label="Import warnings"
                className="max-h-[17dvh] shrink-0 overflow-y-auto rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950"
              >
                <h4 className="font-semibold">
                  Review changes ({preview.revision.warnings.length})
                </h4>
                <ul className="list-disc pl-4 leading-5">
                  {preview.revision.warnings.map((message, i) => (
                    <li key={i}>{message}</li>
                  ))}
                </ul>
              </section>
            )}
            <DocumentPreview key={preview.revision.id} revision={preview.revision} />
          </>
        )}
        {library.owner && target && <Disclosure label={target.label} />}
        <div className="flex flex-wrap justify-end gap-2">
          <ActionButton variant="text" onClick={cancel}>
            Cancel
          </ActionButton>
          <ActionButton variant="primary" disabled={!preview} onClick={confirm}>
            {append ? "Add revision" : "Create page"}
          </ActionButton>
        </div>
      </div>
    </dialog>
  );
}
