import { useId, useState } from "react";
import type { Library } from "../../library/library";
import type { Session } from "../../library/session";
import type { Snapshot } from "../../storage/pages";
import { ActionButton } from "../ActionButton";
import { AccountCopy } from "./AccountCopy";
import { Icon } from "../Icon";

type Props = { library: Library; active: Session; detail: string };
type Confirmation = { visit: number; base: Snapshot; remove: boolean };

function confirmDialog(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  dialog.showModal();
  dialog.querySelector("button")?.focus();
  return () => dialog.close();
}

export function PageActions({ library, active, detail }: Props) {
  const [confirm, setConfirm] = useState<Confirmation | null>(null);
  const titleId = useId();
  const { base } = active;
  if (!base || active.readOnly) return null;
  const visit = library.activation;
  const enabled = library.canManage(visit, base) && !library.managing;
  const date =
    base.entry.previousTime === null ? null : new Date(base.entry.previousTime).toLocaleString();
  return (
    <div className="flex flex-wrap items-center justify-between gap-1 px-3 pb-2 text-xs text-readout">
      <AccountCopy library={library} active={active} />
      {date && <span className="w-full">Previous save · {date}</span>}
      {date && (
        <ActionButton
          variant="text"
          disabled={!enabled}
          onClick={() => setConfirm({ visit, base, remove: false })}
        >
          <Icon name="undo" className="size-4" />
          Restore previous version
        </ActionButton>
      )}
      <ActionButton
        variant="text"
        disabled={!enabled || !!library.remote?.conflicts.has(active.id)}
        onClick={() => setConfirm({ visit, base, remove: true })}
      >
        <Icon name="trash" className="size-4" />
        Move to Trash
      </ActionButton>
      {active.dirty && <span className="w-full">Save this page before recovery or removal.</span>}
      {confirm && (
        <dialog
          ref={confirmDialog}
          aria-labelledby={titleId}
          aria-describedby={titleId + "-description"}
          className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-line bg-white p-5 text-sm text-ink shadow-xl backdrop:bg-ink/35"
          onCancel={(event) => {
            event.stopPropagation();
            event.preventDefault();
            if (!library.managing) setConfirm(null);
          }}
        >
          <h3
            id={titleId}
            className="max-h-[30dvh] overflow-y-auto text-lg font-semibold wrap-anywhere"
          >
            {confirm.remove
              ? "Move “" + confirm.base.title + "” to Trash?"
              : "Restore “" + confirm.base.title + "”?"}
          </h3>
          <p className="mt-1 text-xs text-muted">{detail}</p>
          <p id={titleId + "-description"} className="mt-3 text-readout">
            {confirm.remove
              ? library.remote
                ? "This page will be hidden here immediately. You can restore it for 30 days from account acceptance. After that, both saved versions and all editions are permanently removed."
                : "You can restore this page from Trash for 30 days. After that, both saved versions are permanently removed."
              : "Restore the save from " +
                date +
                "? The current page becomes the previous version and this page’s Undo and Redo history clears."}
            {!confirm.remove &&
              base.page.background.kind === "document" &&
              " The previous title and notes return. All background revisions stay available."}
          </p>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <ActionButton
              variant="text"
              disabled={library.managing}
              onClick={() => setConfirm(null)}
            >
              Cancel
            </ActionButton>
            <ActionButton
              variant={confirm.remove ? "danger" : "primary"}
              disabled={!enabled || confirm.base !== base}
              onClick={async () => {
                if (confirm.remove) await library.remove(confirm.visit, confirm.base);
                else await library.restorePrevious(confirm.visit, confirm.base);
                setConfirm(null);
              }}
            >
              {library.managing ? "Working…" : confirm.remove ? "Move to Trash" : "Restore version"}
            </ActionButton>
          </div>
        </dialog>
      )}
    </div>
  );
}
