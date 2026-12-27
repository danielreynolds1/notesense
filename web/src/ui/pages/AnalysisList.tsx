import { useLayoutEffect, useEffectEvent, useEffect, useRef, useState } from "react";
import type { Workspace } from "../../library/workspace";
import { RepositoryError, type Hit, type Head, type Listing } from "../../repository/protocol";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";

type Results = {
  generation: number;
  focus?: number;
  state: "loading" | "online" | "failed";
  page: Listing<Head | Hit>;
};
const empty = { rows: [], after: null };
const fields = { title: "Title", note: "Typed note", report: "Report" };
const identity = (row: Head) => row.analysis + " · " + row.id;

export function AnalysisList({ workspace }: { workspace: Workspace }) {
  const client = workspace.client!;
  const [query, setQuery] = useState(workspace.query);
  const [result, set] = useState<Results>({ generation: 0, state: "loading", page: empty });
  const latest = useRef(result);
  const request = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const openFirst = useRef(false);
  const restore = useRef(workspace.lastRow);
  const { generation, state, page } = result;
  const ready = state === "online";
  function change(next: Results) {
    latest.current = next;
    set(next);
  }
  function fetchRows(value: string, more = false) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    const { signal } = controller;
    const before = latest.current;
    const generation = before.generation + (more ? 0 : 1);
    const after = more ? before.page.after : null;
    const term = value.trim();
    change({ generation, state: "loading", page: more ? before.page : empty });
    const run = async () => {
      try {
        const read = (after: string | null) =>
          term
            ? client.json<Listing<Hit>>("/search", { query: term, ...(after && { after }) }, signal)
            : client.json<Listing>(
                "/pages" + (after ? "?after=" + encodeURIComponent(after) : ""),
                undefined,
                signal,
              );
        const rows = more ? [...before.page.rows] : [];
        let next = after;
        // A return from a later batch needs fresh authorisation and cursors.
        // Only revisit batches the reader had already requested.
        const target = restore.current;
        do {
          const batch = await read(next);
          if (signal.aborted || !client.current) return;
          rows.push(...batch.rows);
          next = batch.after;
          if (!target || !batch.rows.length || batch.rows.some((row) => row.id === target.id))
            break;
        } while (next && rows.length < target.count);
        const page = { rows, after: next };
        const focus = target
          ? rows.findIndex((row) => row.id === target.id)
          : more
            ? before.page.rows.length
            : -1;
        restore.current = null;
        change({ generation, state: "online", page, focus });
        if (openFirst.current && page.rows[0]) void workspace.open(page.rows[0], page.rows.length);
      } catch (e) {
        if (signal.aborted || !client.current) return;
        if (e instanceof RepositoryError && e.code === "cursor") {
          restore.current = null;
          fetchRows(value);
          return;
        }
        if (e instanceof RepositoryError && e.code === "invalid")
          change({ generation, state: "failed", page: empty });
        else workspace.failed(e);
      }
    };
    if (!term || more) void run();
    else {
      const timer = window.setTimeout(() => void run(), 24);
      signal.addEventListener("abort", () => clearTimeout(timer), { once: true });
    }
  }
  useLayoutEffect(() => {
    // Focus only after React has committed the matching, authorised batch.
    const { focus } = result;
    if (focus !== undefined && focus >= 0)
      list.current?.children[focus]?.querySelector("button")?.focus();
  }, [result]);
  const start = useEffectEvent(() => fetchRows(workspace.query));
  useEffect(() => {
    input.current?.focus();
    start();
    return () => request.current?.abort();
  }, [workspace]);
  return (
    <main className="h-dvh overflow-y-auto bg-panel px-3 py-5 text-sm text-ink sm:py-10">
      <section
        className="mx-auto max-w-2xl rounded-2xl border border-line bg-white shadow-sm"
        aria-label="Page library"
      >
        <div className="flex flex-col gap-3 p-4 sm:p-6">
          <header className="flex items-center gap-2">
            <img src="/notesense.svg" alt="" className="size-7" />
            <h1 className="flex-1 text-lg font-bold">Analyses</h1>
            <ActionButton variant="text" onClick={() => void workspace.logout()}>
              Sign out
            </ActionButton>
          </header>
          <nav
            className="flex flex-wrap items-center gap-1 rounded-xl border border-line p-1"
            aria-label="Page source"
          >
            <ActionButton variant="tool" aria-pressed={false} onClick={workspace.showBrowser}>
              This browser
            </ActionButton>
            <ActionButton variant="tool" aria-pressed={true} onClick={workspace.browse}>
              Analyses
            </ActionButton>
            <span className="ml-auto truncate px-2 text-xs text-muted">
              {client.session.author.name}
            </span>
          </nav>
          <div className="flex flex-wrap items-center justify-between gap-1">
            <label className="text-sm font-medium" htmlFor="analysis-search">
              Search titles, typed notes and reports
            </label>
            <ActionButton variant="text" onClick={workspace.browse}>
              Refresh
            </ActionButton>
          </div>
          <input
            ref={input}
            id="analysis-search"
            type="search"
            autoComplete="off"
            spellCheck={false}
            maxLength={4096}
            className="h-11 w-full rounded-lg border border-line bg-white px-3 text-base text-ink focus:outline-2 focus:outline-accent"
            placeholder="Search analyses"
            value={query}
            onChange={(e) => {
              const value = e.currentTarget.value;
              setQuery(value);
              workspace.search(value);
              restore.current = null;
              openFirst.current = false;
              fetchRows(value);
            }}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key === "Enter") {
                e.preventDefault();
                if (ready && page.rows[0]) void workspace.open(page.rows[0], page.rows.length);
                else openFirst.current = true;
              }
              if (e.key === "Escape" && !query && workspace.report)
                void workspace.open(workspace.report.remote.view);
            }}
          />
          {workspace.message && <p>{workspace.message}</p>}
          <section aria-label="Matches" className="flex transform-gpu flex-col gap-3">
            <output aria-label="Analysis results" className="text-xs text-muted" aria-live="polite">
              {state === "loading"
                ? "Searching…"
                : state === "failed"
                  ? "Search unavailable. Try a different term."
                  : page.rows.length
                    ? page.rows.length +
                      (page.after ? "+" : "") +
                      (page.rows.length === 1 ? " page" : " pages")
                    : query.trim()
                      ? "No matching pages"
                      : "No analyses available"}
            </output>
            <ul
              ref={list}
              aria-label="Analysis pages"
              className="flex flex-col gap-1"
              data-search-generation={generation}
              data-search-state={state}
            >
              {page.rows.map((row) => {
                const hit = "field" in row ? row : null;
                return (
                  <li
                    key={row.id}
                    data-page-id={row.id}
                    data-field={hit?.field}
                    data-revision={hit?.revision}
                  >
                    <button
                      type="button"
                      className="flex w-full cursor-pointer items-start gap-3 rounded-lg border border-line p-3 text-left hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent"
                      onClick={() => void workspace.open(row, page.rows.length)}
                    >
                      <Icon name="page" className="mt-0.5 size-5 shrink-0 text-muted" />
                      <span className="flex min-w-0 flex-col gap-1 wrap-anywhere">
                        <span className="font-semibold">{row.title}</span>
                        <span className="text-xs text-muted">
                          {identity(row)}
                          {hit && " · " + fields[hit.field]}
                          {hit?.revision && " · Revision " + hit.revision}
                        </span>
                        {hit && (
                          <span data-excerpt="" className="text-readout">
                            {hit.excerpt}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
          {page.after && (
            <ActionButton variant="text" disabled={!ready} onClick={() => fetchRows(query, true)}>
              Next pages
            </ActionButton>
          )}
          {workspace.report && (
            <ActionButton
              variant="text"
              onClick={() => void workspace.open(workspace.report!.remote.view)}
            >
              Return to open report
            </ActionButton>
          )}
        </div>
      </section>
    </main>
  );
}
