import { useRef } from "react";
import type { Workspace } from "../../library/workspace";
import type { Report } from "../../repository/report";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";
import { ConflictReview } from "./ConflictReview";

export function ReportHeader({ workspace, report }: { workspace: Workspace; report: Report }) {
  const { view } = report.remote;
  const review = useRef<HTMLButtonElement>(null);
  const status =
    report.problem === "conflict"
      ? "Conflicting edits"
      : report.problem
        ? "Save failed"
        : report.state.text
          ? "Finish text to save"
          : report.state.activeEdit
            ? "Editing"
            : report.pending
              ? "Awaiting acknowledgement"
              : report.acknowledged
                ? "Saved to repository"
                : "Connected";
  return (
    <>
      <h1 className="min-w-0 flex-1">
        <button
          type="button"
          onClick={workspace.browse}
          aria-label={"Analyses, " + view.analysis + ", " + view.title}
          className="inline-flex max-w-full cursor-pointer items-center gap-2 rounded-lg px-1 py-1 text-left hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent"
        >
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-xs text-muted">
              {view.analysis} · {view.id}
            </span>
            <span className="truncate font-semibold">{view.title}</span>
          </span>
          <Icon name="chevron" className="size-4 shrink-0" />
        </button>
      </h1>
      <span className="flex items-center gap-1 text-xs whitespace-normal text-muted">
        <output
          aria-label="Repository save status"
          className="max-w-36 text-right compact-header:max-w-20"
          aria-live="polite"
        >
          {status}
        </output>
        {report.problem ? (
          <button
            type="button"
            className="cursor-pointer rounded-md bg-selection px-2 py-2 font-medium text-selection-ink"
            ref={review}
            onClick={() => {
              workspace.review(true);
            }}
          >
            Review
          </button>
        ) : (
          <span data-preserve-text="">
            <ActionButton
              variant="text"
              label="Refresh report"
              onClick={() => void workspace.refresh()}
            >
              {workspace.refreshing ? "Refreshing…" : "Refresh"}
            </ActionButton>
          </span>
        )}
      </span>
      {report.reviewing && report.review && (
        <ConflictReview
          review={report.review}
          failed={report.problem === "failed"}
          resolve={(value) => workspace.resolve(value)}
          close={() => {
            workspace.review(false);
            requestAnimationFrame(() => review.current?.focus());
          }}
        />
      )}
    </>
  );
}
