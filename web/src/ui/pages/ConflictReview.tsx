import { useId, useState } from "react";
import type { Library } from "../../library/library";
import type { Entry } from "../../storage/catalogue";
import type { Conflict } from "../../sync/view";
import { sameHead } from "../../sync/pull";
import { ActionButton } from "../ActionButton";

function show(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  dialog.showModal();
  dialog.querySelector("button")?.focus();
  return () => dialog.close();
}

type Review = { entry: Entry; conflict: Conflict; visit: number };
export function ConflictReview({ library, conflict }: { library: Library; conflict: Conflict }) {
  const [review, setReview] = useState<Review | null>(null);
  const [discard, setDiscard] = useState(false);
  const [failed, setFailed] = useState(false);
  const label = useId();
  const { id } = conflict;
  const entry = library.catalogue.get(id);
  const ready = conflict.ready && sameHead(conflict.server, library.remote?.heads.get(id));
  const server = review?.conflict.server;
  const removal = review?.conflict.reason === "removal";
  function cancel() {
    if (library.managing) return;
    setReview(null);
    setFailed(false);
    setDiscard(false);
  }
  async function decide(keep: boolean) {
    if (!review || library.managing) return;
    if (await library.resolve({ ...review, keep }, review.visit)) cancel();
    else setFailed(true);
  }

  return (
    <>
      {entry && ready ? (
        <ActionButton
          variant="text"
          label={"Review conflict for " + entry.title}
          aria-haspopup="dialog"
          onClick={() => setReview({ entry, conflict, visit: library.activation })}
        >
          Review conflict
        </ActionButton>
      ) : (
        <span>Reconnect to finish checking both versions.</span>
      )}
      {review && server && (
        <dialog
          ref={show}
          aria-labelledby={label}
          onCancel={(event) => {
            event.preventDefault();
            event.stopPropagation();
            cancel();
          }}
          className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl border border-line bg-white p-4 text-sm wrap-anywhere text-ink shadow-xl backdrop:bg-ink/35"
        >
          <h3 id={label} className="text-lg font-semibold">
            {discard ? "Discard my changes?" : removal ? "Removal paused" : "Review conflict"}
          </h3>
          <p className="mt-2 text-readout">
            {removal
              ? "The account page changed. Dismiss the request and review the latest page before deciding whether to remove it again."
              : review.conflict.reason === "epoch"
                ? "The account was recovered from a backup. Your device kept a separate version."
                : "Your changes are safe on this device. The account has a different version."}
          </p>
          <div className="my-3 rounded-xl bg-panel p-3">
            <p className="font-medium">This device · {review.entry.title}</p>
            <p>
              Save {review.entry.current} · {new Date(review.entry.savedAt).toLocaleString()}
            </p>
            <p className="text-xs text-muted">
              Page {id} · Save ID {review.entry.writeId}
            </p>
          </div>
          <div className="rounded-xl border border-line p-3">
            {"retired" in server ? (
              <p>Account · Page unavailable. Only a new copy can keep your work.</p>
            ) : (
              <>
                <p className="font-medium">Account · {server.title}</p>
                <p>
                  {server.expiresAt === null
                    ? "Updated " + new Date(server.editedAt).toLocaleString()
                    : "Moved to Trash · Expires " + new Date(server.expiresAt).toLocaleString()}
                </p>
                <p className="text-xs text-muted">Version {server.version}</p>
              </>
            )}
          </div>
          {discard && (
            <p className="mt-3 text-red-800">
              Discarding permanently removes this device’s changes to “{review.entry.title}”. The
              account version stays as shown.
            </p>
          )}
          {failed && (
            <p role="alert" className="mt-3 text-red-800">
              Could not apply this choice. Check storage and edits in other tabs, then reopen this
              review.
            </p>
          )}
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <button
              type="button"
              key={String(discard)}
              ref={(node) => {
                if (discard) node?.focus();
              }}
              disabled={library.managing}
              onClick={cancel}
              className="h-9 cursor-pointer rounded-lg px-3 font-medium hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent"
            >
              Cancel
            </button>
            {removal ? (
              <ActionButton
                variant="primary"
                disabled={library.managing}
                onClick={() => void decide(false)}
              >
                Dismiss removal
              </ActionButton>
            ) : discard ? (
              <ActionButton
                variant="danger"
                disabled={library.managing}
                onClick={() => void decide(false)}
              >
                Confirm discard
              </ActionButton>
            ) : (
              <>
                <ActionButton
                  variant="text"
                  disabled={library.managing}
                  onClick={() => setDiscard(true)}
                >
                  Discard my changes
                </ActionButton>
                <ActionButton
                  variant="primary"
                  disabled={library.managing}
                  onClick={() => void decide(true)}
                >
                  Keep my work as a new page
                </ActionButton>
              </>
            )}
          </div>
        </dialog>
      )}
    </>
  );
}
