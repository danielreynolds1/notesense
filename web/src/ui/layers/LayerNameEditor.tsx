import { useId, useLayoutEffect, useRef, type KeyboardEvent } from "react";
import { ActionButton } from "../ActionButton";

type LayerNameEditorProps = {
  draft: string;
  error: string | undefined;
  onChange: (value: string) => void;
  onSave: () => void;
  onCancel: () => void;
  onDismiss: () => void;
};

export function LayerNameEditor({
  draft,
  error,
  onChange,
  onSave,
  onCancel,
  onDismiss,
}: LayerNameEditorProps) {
  const input = useRef<HTMLInputElement>(null);
  const errorId = useId();

  useLayoutEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, []);

  useLayoutEffect(() => {
    input.current?.form?.scrollIntoView({ block: "nearest" });
  }, [error]);

  function cancelOnEscape(event: KeyboardEvent) {
    if (event.key === "Escape" && !event.nativeEvent.isComposing) {
      event.preventDefault();
      onCancel();
    }
  }

  return (
    <div
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) onDismiss();
      }}
    >
      <form
        aria-label="Rename layer"
        className="space-y-2 rounded-xl border border-selection-line bg-white p-2.5"
        onSubmit={(event) => {
          event.preventDefault();
          if (error) input.current?.focus();
          else onSave();
        }}
      >
        <input
          ref={input}
          aria-label="Layer name"
          onKeyDown={cancelOnEscape}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          value={draft}
          onChange={(event) => onChange(event.currentTarget.value)}
          className="h-9 w-full min-w-0 rounded-lg border border-line bg-white px-2.5 text-sm font-medium outline-offset-1 focus:outline-2 focus:outline-accent aria-invalid:border-red-600 stacked:text-base"
        />
        {error && (
          <p role="alert" id={errorId} className="text-xs text-red-700">
            {error}
          </p>
        )}
        <div className="flex justify-end gap-1.5">
          <ActionButton variant="text" onClick={onCancel} onKeyDown={cancelOnEscape}>
            Cancel
          </ActionButton>
          <ActionButton variant="primary" type="submit" onKeyDown={cancelOnEscape}>
            Save
          </ActionButton>
        </div>
      </form>
    </div>
  );
}
