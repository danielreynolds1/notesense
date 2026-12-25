const stores = ["catalogue", "revisions", "items", "preferences", "writers"] as const;
type Store = (typeof stores)[number];
export type Tables = (name: Store) => IDBObjectStore;

export function openDatabase(name = "notesense", disconnected?: () => void, version = 1) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const opening = indexedDB.open(name, version);
    let cancelled = false;
    opening.onblocked = () => {
      cancelled = true;
      reject(new Error("Close other NoteSense tabs to finish updating local storage."));
    };
    opening.onerror = () =>
      reject(
        opening.error?.name === "VersionError"
          ? new Error("These notes need a newer version of NoteSense.")
          : opening.error,
      );
    opening.onupgradeneeded = (event) => {
      if (cancelled) opening.transaction?.abort();
      else if (!event.oldVersion)
        for (const store of stores) opening.result.createObjectStore(store);
    };
    opening.onsuccess = () => {
      const db = opening.result;
      if (cancelled) return db.close();
      db.onversionchange = () => {
        db.close();
        disconnected?.();
      };
      db.onclose = () => disconnected?.();
      resolve(db);
    };
  });
}

export function request<T>(operation: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

// Only await requests from this transaction inside the callback. A successful
// request may still be followed by a quota error or an aborted transaction.
export async function transact<T>(
  db: IDBDatabase,
  stores: Store[],
  mode: IDBTransactionMode,
  run: (table: Tables) => Promise<T>,
) {
  const tx = db.transaction(stores, mode);
  const complete = new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new DOMException("Save interrupted", "AbortError"));
  });
  try {
    const result = await run((name) => tx.objectStore(name));
    await complete;
    return result;
  } catch (error) {
    try {
      tx.abort();
    } catch {
      // A request error can already have aborted the transaction.
    }
    await complete.catch(() => {});
    throw error;
  }
}

export function pageRange(id: string) {
  return IDBKeyRange.bound([id], [id, []]);
}
