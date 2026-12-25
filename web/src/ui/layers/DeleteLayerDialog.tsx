import { useId, useLayoutEffect, useRef } from "react";
import { ActionButton } from "../ActionButton";

type DeleteLayerDialogProps = {
  name: string;
  onCancel: () => void;
  onConfirm: () => void;
};

export function DeleteLayerDialog({ name, onCancel, onConfirm }: DeleteLayerDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useId();
  const description = useId();

  useLayoutEffect(() => {
    const modal = dialog.current;
    if (!modal) return;
    modal.showModal();
    return () => modal.close();
  }, []);

  return (
    <dialog
      ref={dialog}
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
        This removes the layer and all its notes. You can't undo this action.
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
