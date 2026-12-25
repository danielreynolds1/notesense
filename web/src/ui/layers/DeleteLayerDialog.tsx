import { useId } from "react";
import { ActionButton } from "../ActionButton";

type DeleteLayerDialogProps = {
  name: string;
  recovery: "Undo" | "Redo";
  onCancel: () => void;
  onConfirm: () => void;
};

function showConfirmation(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  dialog.showModal();
  // A scrollable heading can otherwise receive focus before the Cancel button.
  dialog.querySelector("button")?.focus();
  return () => dialog.close();
}

export function DeleteLayerDialog({ name, recovery, onCancel, onConfirm }: DeleteLayerDialogProps) {
  const title = useId();
  const description = `${title}-description`;

  return (
    <dialog
      ref={showConfirmation}
      aria-labelledby={title}
      aria-describedby={description}
      className="m-auto w-[calc(100%-2rem)] max-w-sm rounded-2xl border border-line bg-white p-5 text-ink shadow-xl backdrop:bg-ink/35"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <h2 id={title} className="max-h-[35dvh] overflow-y-auto text-lg font-semibold wrap-anywhere">
        Delete “{name}”?
      </h2>
      <p id={description} className="mt-2 text-sm text-muted">
        This removes the layer and all its notes. Use {recovery} to restore them during this
        session.
      </p>
      <div className="mt-5 flex justify-end gap-2">
        <ActionButton variant="text" onClick={onCancel}>
          Cancel
        </ActionButton>
        <ActionButton variant="danger" onClick={onConfirm}>
          Delete layer
        </ActionButton>
      </div>
    </dialog>
  );
}
