import { useId, useState } from "react";
import type { Library } from "../../library/library";
import type { Session } from "../../library/session";
import type { Outcome, Selection } from "../../library/copy";
import { useWorkspace } from "../workspace";
import { ActionButton } from "../ActionButton";

export function Disclosure({ label }: { label: string }) {
  return (
    <p className="rounded-lg bg-selection px-3 py-2 text-xs leading-5 text-selection-ink">
      Destination · <strong>{label}</strong>. The service receives the notes, original files,
      approved layouts and embedded images for every included revision. Original files can contain
      material omitted from the preview.
    </p>
  );
}
function show(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  dialog.showModal();
  dialog.querySelector("button")?.focus();
  return () => dialog.close();
}
export function AccountCopy({ library, active }: { library: Library; active: Session }) {
  const workspace = useWorkspace();
  const [selected, setSelected] = useState<Selection | null>(null);
  const [result, setResult] = useState<Outcome | null>(null);
  const titleId = useId();
  const { base } = active;
  if (!workspace?.access || library.owner || !base || active.readOnly) return null;
  const { access, busy } = workspace;
  const canCopy = !!workspace.client && !busy && library.canManage(library.activation, base);
  const changed =
    selected &&
    (result === "changed" || selected.context !== access.context || selected.source !== base);
  const collision = result === "collision";
  return (
    <>
      <ActionButton
        variant="text"
        aria-haspopup="dialog"
        disabled={!canCopy}
        onClick={() => {
          setSelected({ source: base, visit: library.activation, context: access.context });
          setResult(null);
        }}
      >
        Copy to account
      </ActionButton>
      {!workspace.client && <span>Connect and sign in to copy this page.</span>}
      {selected && (
        <dialog
          ref={show}
          aria-labelledby={titleId}
          className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-line bg-white p-5 text-sm text-ink shadow-xl backdrop:bg-ink/35"
          onCancel={(event) => {
            event.preventDefault();
            event.stopPropagation();
            if (!busy) setSelected(null);
          }}
        >
          <div className="flex flex-col gap-3 wrap-anywhere">
            <h3 id={titleId} className="text-lg font-semibold">
              Copy “{selected.source.title}” to account?
            </h3>
            <p>
              Saved {new Date(selected.source.entry.savedAt).toLocaleString()} · #
              {selected.source.entry.id.slice(-6)}. The original stays in this browser as a separate
              page.
            </p>
            <Disclosure label={access.label} />
            <output className="text-readout">
              {changed
                ? "The page or account changed. Cancel and select the saved page again."
                : collision
                  ? "That page ID is already in use. You can make a separate page with a new ID."
                  : result === "unavailable"
                    ? "Could not copy the page. Check your connection and local storage."
                    : ""}
            </output>
            <div className="flex flex-wrap justify-end gap-2">
              <ActionButton disabled={busy} variant="text" onClick={() => setSelected(null)}>
                Cancel
              </ActionButton>
              <ActionButton
                variant="primary"
                disabled={!!changed || !canCopy}
                onClick={() => void workspace.copy(selected, collision).then(setResult)}
              >
                {collision ? "Copy with a new ID" : "Copy page"}
              </ActionButton>
            </div>
          </div>
        </dialog>
      )}
    </>
  );
}
