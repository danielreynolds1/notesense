import { useEffect, useId, useRef, useState } from "react";
import type { ImportDestination, Library } from "../../library/library";
import type { Session } from "../../library/session";
import { retention } from "../../storage/trash";
import { ActionButton } from "../ActionButton";
import { useWorkspace } from "../workspace";
import { Icon } from "../Icon";
import { ImportDialog } from "./ImportDialog";
import { PageActions } from "./PageActions";
import { detail, status } from "./status";

type Props = { library: Library; active: Session; details: boolean; close: () => void };
const field =
  "h-10 w-full min-w-0 rounded-lg border border-line bg-white px-3 text-base text-ink placeholder:text-muted focus:outline-2 focus:outline-accent";
const localOnly =
  "Saved pages and one previous version live in this browser. Clearing site data can remove both. Unsaved work can be lost when you close or reload this tab.";

function showPanel(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  dialog.showModal();
  dialog.querySelector<HTMLInputElement>("input[type=search]")?.focus();
  return () => dialog.close();
}

function selectTitle(input: HTMLInputElement | null) {
  input?.focus();
  input?.select();
}

function PageWarnings({ library, active }: Pick<Props, "library" | "active">) {
  const visit = library.activation;
  return (
    <>
      {library.unavailable && (
        <div className="rounded-lg bg-red-50 p-3 text-sm text-red-900">
          <p>Storage unavailable. {library.unavailable}</p>
          {!active.dirty && (
            <ActionButton variant="text" onClick={() => void library.retry(active.id)}>
              Retry
            </ActionButton>
          )}
        </div>
      )}
      {library.notice && (
        <div className="flex items-center justify-between gap-1 rounded-lg bg-red-50 p-3 text-red-900">
          <p>{library.notice}</p>
          <ActionButton variant="text" onClick={() => library.dismissNotice()}>
            Dismiss
          </ActionButton>
        </div>
      )}
      {active.placeFailed && (
        <div className="rounded-lg bg-panel p-3 text-readout">
          <p>
            The selected layer or view might not be restored. This does not affect saved content.
          </p>
          <ActionButton variant="text" onClick={() => void library.retry(active.id)}>
            Retry view
          </ActionButton>
        </div>
      )}
      {[...library.sessions.values()]
        .filter((session) => session.dirty)
        .map((session) => (
          <div
            key={session.id}
            className={`rounded-lg px-3 py-2 text-sm ${session.failure ? "bg-red-50 text-red-900" : "bg-panel text-readout"}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-1">
              <strong className="min-w-0 font-medium">
                {session.title} · {session.failure ? "Save failed" : "Saving"}
              </strong>
              {session.failure &&
                (session.readOnly ? (
                  <ActionButton variant="text" onClick={() => void library.copy(session.id, visit)}>
                    Keep edits as a copy
                  </ActionButton>
                ) : (
                  <ActionButton
                    variant="text"
                    label={"Retry saving " + session.title}
                    onClick={() => void library.retry(session.id)}
                  >
                    Retry
                  </ActionButton>
                ))}
            </div>
            {session.failure && <p className="text-xs">{session.failure}</p>}
          </div>
        ))}
    </>
  );
}

export function PagePanel({ library, active, details, close }: Props) {
  const workspace = useWorkspace();
  const [query, search] = useState("");
  const [draft, rename] = useState<string | null>(null);
  const [destination, setDestination] = useState<ImportDestination | null>(null);
  const titleId = useId();
  const localSearch = useRef<HTMLInputElement>(null);
  const renameButton = useRef<HTMLButtonElement>(null);
  const visit = library.activation;
  const rows = library.rows();
  const filtered = library.rows(query);
  const trash = library.trash.rows();
  useEffect(() => {
    void library.refresh();
  }, [library]);

  function endRename() {
    rename(null);
    requestAnimationFrame(() => renameButton.current?.focus());
  }

  function choose(id: string) {
    if (visit !== library.activation) return;
    if (id === active.id && !active.readOnly) close();
    else void library.open(id);
  }

  return (
    <dialog
      ref={showPanel}
      aria-labelledby={titleId}
      className="m-auto max-h-[min(90dvh,48rem)] w-[calc(100%-1.5rem)] max-w-lg overflow-y-auto rounded-2xl border border-line bg-white text-sm break-words whitespace-normal text-ink shadow-xl backdrop:bg-ink/35"
      onCancel={(event) => {
        if (event.currentTarget !== event.target) return;
        event.preventDefault();
        if (draft !== null) endRename();
        else close();
      }}
    >
      <div className="flex flex-col gap-3 p-5 wrap-anywhere stacked:p-3">
        <div className="flex items-center gap-2">
          <h2 id={titleId} className="mr-auto text-xl font-semibold">
            Pages
          </h2>
          <ActionButton variant="primary" onClick={() => library.create()}>
            <Icon name="plus" className="size-4" />
            New page
          </ActionButton>
          <ActionButton variant="icon" label="Close pages" onClick={close}>
            <Icon name="close" />
          </ActionButton>
        </div>
        {workspace && (
          <nav aria-label="Page source" className="flex gap-1 rounded-xl border border-line p-1">
            <ActionButton
              variant="tool"
              aria-pressed={true}
              onClick={() => localSearch.current?.focus()}
            >
              This browser
            </ActionButton>
            <ActionButton
              variant="tool"
              aria-pressed={false}
              onClick={() => {
                close();
                workspace.showAnalyses();
              }}
            >
              Analyses
            </ActionButton>
          </nav>
        )}
        <div className="flex flex-wrap gap-1 rounded-lg bg-panel p-1 text-selection-ink">
          <ActionButton variant="text" aria-haspopup="dialog" onClick={() => setDestination("new")}>
            <Icon name="page" className="size-4" />
            Import document
          </ActionButton>
          {active.state.page.background.kind === "document" && !active.readOnly && (
            <ActionButton
              variant="text"
              aria-haspopup="dialog"
              onClick={() => setDestination("revision")}
            >
              Import background revision
            </ActionButton>
          )}
        </div>
        {destination && (
          <ImportDialog
            destination={destination}
            library={library}
            active={active}
            cancel={() => setDestination(null)}
            accepted={close}
          />
        )}
        {details && (
          <div className="rounded-xl bg-panel p-3">
            <p className="mb-1 font-medium">
              {active.title} · {status(active)}
            </p>
            <p className="text-xs leading-5 text-muted">{localOnly}</p>
          </div>
        )}
        <PageWarnings library={library} active={active} />
        <input
          className={field}
          ref={localSearch}
          type="search"
          aria-label="Search pages"
          placeholder="Search pages"
          value={query}
          onChange={(e) => search(e.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              close();
              return;
            }
            if (event.key === "Enter" && !event.nativeEvent.isComposing && filtered[0])
              choose(filtered[0].id);
          }}
        />
        <ul aria-label="Recent pages" className="flex flex-col gap-1">
          {filtered.map((row) => {
            const current = row.id === active.id;
            const session = library.sessions.get(row.id);
            const problem = library.unreadable.get(row.id);
            return (
              <li
                key={row.id}
                data-page-id={row.id}
                className={`rounded-xl border ${current ? "border-selection-line bg-selection" : "border-transparent hover:bg-panel"}`}
              >
                <div className="flex items-center gap-1 pr-1">
                  <button
                    type="button"
                    aria-current={current ? "page" : undefined}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-lg px-3 py-2.5 text-left focus-visible:outline-2 focus-visible:outline-accent"
                    onClick={() => choose(row.id)}
                  >
                    <Icon
                      name="page"
                      className={current ? "size-5 text-accent" : "size-5 text-muted"}
                    />
                    <span className="min-w-0">
                      <span className="block font-medium">{row.title}</span>
                      <span className="block text-xs leading-5 text-muted">
                        {detail(row, rows)}
                      </span>
                      <span className="block text-xs text-selection-ink">
                        {current && (active.readOnly ? "Current · Reopen" : "Current")}
                        {session?.dirty && (current ? " · " : "") + status(session)}
                      </span>
                    </span>
                  </button>
                  {current && !active.readOnly && (
                    <button
                      ref={renameButton}
                      type="button"
                      aria-label="Rename page"
                      title="Rename page"
                      className="inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg text-selection-ink hover:bg-control-hover focus-visible:outline-2 focus-visible:outline-accent"
                      onClick={() => rename(active.title)}
                    >
                      <Icon name="rename" />
                    </button>
                  )}
                </div>
                {problem && (
                  <div className="px-3 pb-2 text-xs text-red-800">
                    <p>{problem.message}</p>
                    {problem.recoverable ? (
                      <ActionButton
                        variant="text"
                        onClick={() => void library.copy(row.id, visit, "previous")}
                      >
                        Recover as a copy
                      </ActionButton>
                    ) : (
                      <p>No readable previous version is available. The original is unchanged.</p>
                    )}
                  </div>
                )}
                {current && draft === null && (
                  <PageActions active={active} library={library} detail={detail(row, rows)} />
                )}
                {current && draft !== null && (
                  <form
                    className="flex flex-wrap justify-end gap-2 px-3 pb-3"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!draft.trim()) return;
                      library.rename(visit, draft);
                      endRename();
                    }}
                  >
                    <input
                      ref={selectTitle}
                      className={field}
                      aria-label="Page title"
                      value={draft}
                      aria-invalid={!draft.trim()}
                      onChange={(event) => rename(event.currentTarget.value)}
                    />
                    {!draft.trim() && (
                      <p className="w-full text-xs text-red-800">Enter a page title.</p>
                    )}
                    <ActionButton variant="text" onClick={endRename}>
                      Cancel
                    </ActionButton>
                    <ActionButton type="submit" variant="primary" disabled={!draft.trim()}>
                      Rename
                    </ActionButton>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
        {!filtered.length && <p className="p-3 text-center text-muted">No matching pages</p>}
        <details className="border-t border-line pt-2">
          <summary className="cursor-pointer rounded-lg px-2 py-2 font-medium text-readout hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent">
            Trash ({trash.length})
          </summary>
          {!trash.length && (
            <p className="px-3 py-2 text-xs text-muted">
              Trash is empty. Removed pages stay here for 30 days.
            </p>
          )}
          <ul aria-label="Trashed pages">
            {trash.map((row) => (
              <li key={row.id} className="flex items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="font-medium">{row.title}</p>
                  <p className="text-xs text-muted">{detail(row, trash)}</p>
                  <p className="text-xs text-muted">
                    Expires {new Date(row.deletedAt! + retention).toLocaleString()}
                  </p>
                </div>
                <ActionButton
                  variant="text"
                  label={"Restore " + row.title}
                  disabled={library.managing || !library.store}
                  onClick={() => void library.restoreTrash(row, visit)}
                >
                  Restore
                </ActionButton>
              </li>
            ))}
          </ul>
        </details>
        {!details && (
          <p className="border-t border-line pt-3 text-xs leading-5 text-muted">{localOnly}</p>
        )}
      </div>
    </dialog>
  );
}
