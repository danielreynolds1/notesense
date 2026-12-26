import { useEffect, useMemo, useState } from "react";
import type { Library } from "../../library/library";
import { fold } from "../../sync/fold";
import { ServiceError, batchSize } from "../../sync/protocol";
import { localChanges, PageSearch, type ResultRow } from "../../sync/search";
import { identifiers } from "./status";

type Response = {
  scope: object;
  windows: ResultRow[][];
  more: boolean;
  load: () => void;
  failed: boolean;
};
const delay = 35;

export function usePageSearch(library: Library) {
  const [input, change] = useState({ value: "", serial: 0 });
  const [answer, show] = useState<Response | null>(null);
  const [position, move] = useState<{ scope: object; index: number } | null>(null);
  const sync = library.remote;
  const client = sync?.client?.account.owner === library.owner ? sync.client : null;
  const query = input.value.trim();
  const pending = Array.from(library.sessions.values())
    .filter((s) => s.dirty || s === library.active)
    .map((s) => [s.id, s.title, s.editedAt, s.dirty, s.base?.entry.writeId]);
  const key = JSON.stringify(pending);
  const revision = sync?.generation ?? library.snapshot();
  const { activation: visit, catalogueVersion } = library;
  // The editor is a mutable external store. Snapshot the bits that change
  // list membership separately from progress indicators and the query.
  const source = useMemo(() => ({ library, sync, revision, key }), [library, sync, revision, key]);
  const catalogue = useMemo(() => {
    const rows = source.library.rows();
    return { rows, ids: identifiers(rows), catalogueVersion };
  }, [source, catalogueVersion]);
  const changes = useMemo(() => localChanges(source.library), [source]);
  const scope = useMemo(
    () => ({ library, client, query, changes, visit, serial: input.serial }),
    [library, client, query, changes, visit, input.serial],
  );
  const index = position?.scope === scope ? position.index : 0;
  const response = answer?.scope === scope ? answer : null;
  const connected = !!(client && query && !response?.failed);

  useEffect(() => {
    const { client, query, changes, library, visit } = scope;
    if (!client || !query) return;
    const controller = new AbortController();
    const { signal } = controller;
    let from = new PageSearch(client, query, changes, signal);
    let windows: ResultRow[][] = [];
    let loading = false;
    const valid = () =>
      !signal.aborted &&
      client.current() &&
      client === library.remote?.client &&
      library.activation === visit;
    const load = () => {
      void fetchNext();
    };
    async function fetchNext(restart = true): Promise<void> {
      if (loading || !valid()) return;
      loading = true;
      try {
        const result = await from.next();
        if (!valid()) return;
        if (result.rows.length || !windows.length) windows = [...windows, result.rows];
        else move({ scope, index: windows.length - 1 });
        show({ scope, windows, more: result.more, load, failed: false });
      } catch (error) {
        if (!valid()) return;
        if (restart && error instanceof ServiceError && error.code === "cursor" && client) {
          from = new PageSearch(client, query, changes, signal);
          windows = [];
          loading = false;
          move(null);
          show(null);
          return fetchNext(false);
        }
        move(null);
        show({ scope, windows: [], more: false, load, failed: true });
      } finally {
        loading = false;
      }
    }
    const timer = setTimeout(load, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [scope]);

  const local = useMemo(() => {
    if (connected) return [];
    if (!query) return catalogue.rows;
    const term = fold(query);
    return catalogue.rows.filter((row) => fold(row.title).includes(term));
  }, [catalogue, connected, query]);
  const offset = index * batchSize;
  const rows: ResultRow[] = connected
    ? (response?.windows[index] ?? [])
    : local.slice(offset, offset + batchSize);
  const busy = connected && !response?.windows[index];
  const more = connected
    ? !!response && (index + 1 < response.windows.length || response.more)
    : offset + batchSize < local.length;
  function go(next: number) {
    if (next < 0 || busy) return;
    if (connected && response && next >= response.windows.length) response.load();
    move({ scope, index: next });
  }
  const setQuery = (value: string) => change((old) => ({ value, serial: old.serial + 1 }));
  const coverage = !sync
    ? "Titles in this browser."
    : !client
      ? "Content search unavailable. Searching known titles on this device."
      : response?.failed
        ? "Content search failed. Showing known titles on this device."
        : "Account titles, typed notes and the latest imported text.";
  return {
    input,
    setQuery,
    rows,
    scope,
    ids: catalogue.ids,
    go,
    index,
    busy,
    more,
    offset,
    connected,
    failed: !!response?.failed,
    coverage,
    changes: changes.ids.size,
    query,
    currentPage: () =>
      Math.floor(catalogue.rows.findIndex((row) => row.id === library.active?.id) / batchSize),
  };
}
