import { useLayoutEffect, useRef, useState, type Dispatch } from "react";
import type { EditorAction } from "../../editor/reducer";
import type { Selection } from "../../editor/selection";
import { selectedRevision, type DocumentBackground } from "../../model/background";
import type { NoteItem } from "../../model/page";
import type { Viewport } from "../../model/viewport";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";
import { AnchorPicker } from "./AnchorPicker";
import { AnchorWarnings, type Missing } from "./AnchorWarnings";

type Props = {
  background: DocumentBackground;
  revisionId: string;
  selection: Selection | null;
  items: readonly NoteItem[];
  view: Viewport;
  missing: Missing;
  dispatch: Dispatch<EditorAction>;
};

export function DocumentBar({
  background,
  revisionId,
  dispatch,
  selection,
  items,
  view,
  missing,
}: Props) {
  const [picking, pick] = useState<Selection | null>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  const revision = selectedRevision(background, revisionId);
  const attached = items.filter((item) => item.binding);
  const first = attached[0]?.binding?.key;
  const common = first && items.every((item) => item.binding?.key === first) ? first : null;
  const label = attached.length ? "Reassign anchor" : "Attach to anchor";
  function dismiss(focus: boolean) {
    restore.current = focus;
    pick(null);
  }
  function apply(key: string | null) {
    if (!selection) return;
    dismiss(true);
    dispatch({ type: "selection/attach", selection, revisionId, key });
  }
  useLayoutEffect(() => {
    if (restore.current && launcher.current) {
      restore.current = false;
      launcher.current.focus({ preventScroll: true });
    }
  });
  if (picking && picking === selection && revision)
    return <AnchorPicker revision={revision} view={view} accept={apply} dismiss={dismiss} />;
  return (
    <section
      aria-label="Document background"
      className="flex min-w-0 items-center gap-2 border-b border-line bg-panel px-6 py-1 text-sm text-readout [grid-area:document] stacked:gap-1 stacked:px-2 compact-header:[&_button]:min-w-9 compact-header:[&_button]:px-1.5"
    >
      <label className="flex max-w-sm min-w-0 flex-1 items-center gap-2 font-medium">
        <span className="max-[960px]:sr-only">Background revision</span>
        <select
          aria-label="Background revision"
          className="h-9 w-0 min-w-0 flex-1 cursor-pointer truncate rounded-lg border border-line bg-white px-2 font-normal text-ink focus-visible:outline-2 focus-visible:outline-accent"
          value={revisionId}
          onChange={(event) => dispatch({ type: "view/revision", id: event.currentTarget.value })}
        >
          {background.revisions.map((revision, index) => (
            <option key={revision.id} value={revision.id}>
              {index + 1} · {revision.source.name}
            </option>
          ))}
        </select>
      </label>
      <ActionButton
        variant="text"
        label="Find document"
        onClick={() => dispatch({ type: "view/document" })}
      >
        <Icon name="page" className="size-4 compact-header:hidden" />
        <span>
          Find <span className="icon-nav:hidden">document</span>
        </span>
      </ActionButton>
      <AnchorWarnings missing={missing} dispatch={dispatch} />
      {selection && items.length > 0 && (
        <>
          <output
            aria-label="Selection anchor"
            className="max-w-32 truncate text-xs font-medium max-[960px]:sr-only"
          >
            {common ? "Attached to " + common : attached.length ? "Mixed anchors" : "Unattached"}
          </output>
          <button
            ref={launcher}
            type="button"
            aria-label={label}
            title={label}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center justify-center gap-1 rounded-lg bg-selection px-2 font-medium text-selection-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-accent"
            onClick={() => pick(selection)}
          >
            <span className="compact-tools:hidden">{label}</span>
            <span className="hidden max-w-16 truncate compact-tools:inline">
              {common ?? (attached.length ? "Change" : "Attach")}
            </span>
          </button>
          {!!attached.length && (
            <ActionButton variant="text" label="Detach from anchor" onClick={() => apply(null)}>
              Detach
            </ActionButton>
          )}
        </>
      )}
    </section>
  );
}
