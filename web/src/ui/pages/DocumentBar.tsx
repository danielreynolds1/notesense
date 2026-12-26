import type { Dispatch } from "react";
import type { EditorAction } from "../../editor/reducer";
import type { DocumentBackground } from "../../model/background";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";

type Props = {
  background: DocumentBackground;
  revisionId: string;
  dispatch: Dispatch<EditorAction>;
};

export function DocumentBar({ background, revisionId, dispatch }: Props) {
  return (
    <section
      aria-label="Document background"
      className="flex min-w-0 items-center gap-2 border-b border-line bg-panel px-6 py-1 text-sm text-readout [grid-area:document] stacked:gap-1 stacked:px-2"
    >
      <label className="flex max-w-sm min-w-0 flex-1 items-center gap-2 font-medium">
        <span className="stacked:sr-only">Background revision</span>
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
        <Icon name="page" className="size-4" />
        <span>
          Find <span className="icon-nav:hidden">document</span>
        </span>
      </ActionButton>
    </section>
  );
}
