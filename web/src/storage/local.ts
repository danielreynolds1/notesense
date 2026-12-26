import { findEntry, listPages, type Entry } from "./catalogue";
import { transact } from "./database";
import { readCopy, readPage, savePage, type Save } from "./pages";
import { preference, remember, type ViewPreference } from "./preferences";
import { claimPage } from "./writers";
import { changeTrash, purgePage } from "./trash";

// The coordinator owns the connection. Tests can delay or fail individual
// operations without altering the editor reducer or browser APIs.
export function localStore(db: IDBDatabase, nextId: () => string, now = Date.now) {
  return {
    database: db,
    list: () => listPages(db),
    lookup: (id: string) =>
      transact(db, ["catalogue"], "readonly", (table) => findEntry(table, id)),
    claim: (id: string) => claimPage(db, id, nextId(), now),
    read: (id: string, which?: "current" | "previous") => readPage(db, id, which),
    copy: (id: string, newId: string, which?: "current" | "previous") =>
      readCopy(db, id, newId, which),
    save: (save: Save) => savePage(db, save, now),
    trash: (row: Entry, token: string, action: "remove" | "restore") =>
      changeTrash(db, row, token, action, now),
    purge: (row: Entry) => purgePage(db, row, now),
    preference: (id?: string) => preference(db, id),
    remember: (id: string, token: string, generation: number, value: ViewPreference | "last") =>
      remember(db, id, token, generation, value, now),
    close: () => db.close(),
  };
}

export type PageStore = Omit<ReturnType<typeof localStore>, "database"> & {
  database?: IDBDatabase;
};
