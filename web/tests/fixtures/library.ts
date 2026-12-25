import { vi } from "vitest";
import type { Page } from "../../src/model/page";
import type { PageStore } from "../../src/storage/local";
import type { Save, Snapshot } from "../../src/storage/pages";
import type { ViewPreference } from "../../src/storage/preferences";
import { Library } from "../../src/library/library";

export function deferred<T>() {
  let resolve!: (result: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

export const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

export function saved(
  page: Page,
  title: string,
  revision = 1,
  generation = 1,
  writeId = title + revision,
): Snapshot {
  return {
    page,
    title,
    revision,
    index: new Map(),
    retire: [],
    entry: {
      id: page.id,
      title,
      editedAt: revision,
      current: revision,
      previous: revision === 1 ? null : revision - 1,
      previousTime: revision === 1 ? null : revision - 1,
      savedAt: revision,
      writeId,
      generation,
      deletedAt: null,
    },
  };
}

export function memory(...pages: Snapshot[]) {
  let seq = 0;
  const id = () => "id-" + ++seq;
  let time = 100;
  const clock = () => ++time;
  const records = new Map(pages.map((page) => [page.page.id, page]));
  const places = new Map<string, string | ViewPreference>();
  const released = new Set<string>();
  function persist(save: Save) {
    const snapshot = saved(
      save.page,
      save.title,
      (save.base?.revision ?? 0) + 1,
      save.base?.entry.generation,
      save.writeId,
    );
    const result = { ...snapshot, entry: { ...snapshot.entry, editedAt: save.editedAt } };
    records.set(save.page.id, result);
    return result;
  }
  const store = {
    list: vi.fn<PageStore["list"]>(async () => [...records.values()].map((item) => item.entry)),
    lookup: vi.fn<PageStore["lookup"]>(async (key) => records.get(key)?.entry),
    claim: vi.fn<PageStore["claim"]>(async (key) => ({
      entry: records.get(key)?.entry,
      owner: {
        token: id(),
        current: () => true,
        renew: async () => true,
        release: async () => {
          released.add(key);
        },
      },
    })),
    read: vi.fn<PageStore["read"]>(async (key) => structuredClone(records.get(key)!)),
    copy: vi.fn<PageStore["copy"]>(async (key, newId) => {
      const source = records.get(key)!;
      return { page: { ...source.page, id: newId }, title: source.title + " (copy)" };
    }),
    save: vi.fn<PageStore["save"]>(async (save) => persist(save)),
    preference: vi.fn<PageStore["preference"]>(async (key) => places.get(key ?? "last")),
    remember: vi.fn<PageStore["remember"]>(async (key, _token, _generation, view) => {
      if (view === "last") places.set("last", key);
      else places.set(key, view);
    }),
    close: vi.fn(),
    trash: vi.fn<PageStore["trash"]>(),
    purge: vi.fn<PageStore["purge"]>(),
  } satisfies PageStore;
  const connect = vi.fn(async (_disconnected: () => void) => store);
  const makeLibrary = () => new Library(connect, id, clock);
  const library = makeLibrary();
  return { library, store, connect, makeLibrary, records, places, persist, released };
}
