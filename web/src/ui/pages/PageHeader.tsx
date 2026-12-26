import { useState } from "react";
import type { Library } from "../../library/library";
import type { Session } from "../../library/session";
import { Icon } from "../Icon";
import { PagePanel } from "./PagePanel";
import { useWorkspace } from "../workspace";
import { syncStatus } from "./SyncDetails";
import { feedback } from "./status";

type Props = { library: Library; active: Session };

export function PageHeader({ library, active }: Props) {
  const [panel, setPanel] = useState<"pages" | "details" | null>(null);
  const { primary, warning, alert } = feedback(library, active);
  const workspace = useWorkspace();
  const sync = syncStatus(library, active, workspace?.offline);
  const other =
    library.remote && [...library.remote.failures.keys()].some((id) => id !== active.id);
  const waiting =
    library.remote && [...library.remote.queues.keys()].some((id) => id !== active.id);
  const summary =
    sync + (other ? " · Other sync failed" : waiting ? " · Other changes pending" : "");
  return (
    <>
      <h1 className="min-w-0 border-l border-line pl-3 text-base font-medium stacked:pl-1 stacked:text-sm">
        <button
          type="button"
          title={active.title}
          aria-label={"Pages, " + active.title}
          aria-haspopup="dialog"
          aria-expanded={panel === "pages"}
          className="flex h-10 max-w-full cursor-pointer items-center gap-2 rounded-lg px-2 hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-accent stacked:gap-1 stacked:px-1"
          onClick={(event) => {
            event.currentTarget.focus();
            setPanel("pages");
          }}
        >
          <Icon name="page" className="size-5 text-muted stacked:hidden" />
          <span className="truncate">{active.title}</span>
          <Icon name="chevron" className="size-4 text-muted" />
        </button>
      </h1>
      <button
        type="button"
        aria-label={
          "Save details, " +
          primary +
          (warning ? ", " + warning : "") +
          (summary ? ", " + summary : "")
        }
        aria-haspopup="dialog"
        aria-expanded={panel === "details"}
        onClick={(event) => {
          event.currentTarget.focus();
          setPanel("details");
        }}
        className={`ml-auto inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 text-xs font-normal hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-accent stacked:px-1 ${alert ? "text-red-800" : "text-muted"}`}
      >
        <Icon
          name={
            alert
              ? "session"
              : active.readOnly
                ? "lock"
                : primary === "Saved locally"
                  ? "tick"
                  : "page"
          }
          className="size-4 compact-header:hidden"
        />
        <output
          aria-label="Save status"
          aria-live="polite"
          aria-atomic="true"
          className={
            sync
              ? "inline-flex max-w-40 flex-col items-end text-right leading-tight whitespace-normal stacked:max-w-32"
              : "inline-flex items-center gap-1.5"
          }
        >
          <span>{primary}</span>
          {summary && <span className="text-selection-ink">{summary}</span>}
          {warning && (
            <span
              className={`rounded-md px-1.5 py-1 ${alert ? "bg-red-50 text-red-800" : "bg-selection text-selection-ink"}`}
            >
              <span className="sr-only">, </span>
              {warning}
            </span>
          )}
        </output>
      </button>
      {panel && (
        <PagePanel
          key={active.state.revisionVisit}
          library={library}
          active={active}
          details={panel === "details"}
          close={() => setPanel(null)}
        />
      )}
    </>
  );
}
