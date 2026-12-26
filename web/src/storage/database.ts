const original = ["catalogue", "revisions", "items", "preferences", "writers"] as const;
export const documentStores = ["backgrounds", "images"] as const;
export const accountStores = ["heads", "pending", "pins", "conflicts", "sync"] as const;
export type Store =
  | (typeof original)[number]
  | (typeof documentStores)[number]
  | (typeof accountStores)[number];
export const accountVersion = 2;
export function accountName(owner: string) {
  if (!/^[a-zA-Z0-9_-]{1,256}$/.test(owner)) throw new Error("Invalid account identity.");
  return "notesense-account-" + owner;
}
export function openAccount(owner: string, disconnected?: () => void) {
  return connect(accountName(owner), accountVersion, true, disconnected);
}
export type Tables = (name: Store) => IDBObjectStore;

export function openDatabase(name = "notesense", disconnected?: () => void, version = 2) {
  return connect(name, version, false, disconnected);
}

function connect(name: string, version: number, account: boolean, disconnected?: () => void) {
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
      if (cancelled) return opening.transaction?.abort();
      if (!event.oldVersion) for (const store of original) opening.result.createObjectStore(store);
      if (account) {
        if (!event.oldVersion)
          for (const store of documentStores) opening.result.createObjectStore(store);
        if (event.oldVersion < 2)
          for (const store of accountStores) opening.result.createObjectStore(store);
      } else if (event.oldVersion < 2 && version >= 2)
        for (const store of documentStores) opening.result.createObjectStore(store);
    };
    opening.onsuccess = () => {
      const db = opening.result;
      if (cancelled) return db.close();
      if (
        account &&
        ![...original, ...documentStores, ...accountStores].every((key) =>
          db.objectStoreNames.contains(key),
        )
      ) {
        db.close();
        return reject(new Error("This account needs a compatible version of NoteSense."));
      }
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
