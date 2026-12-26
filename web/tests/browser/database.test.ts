import { expect, test, vi } from "vitest";
import { openDatabase, request, transact } from "../../src/storage/database";
import { listPages } from "../../src/storage/catalogue";
import { testDatabase } from "./database";
import { encodeItem, encodePage } from "../../src/storage/document";
import { readPage } from "../../src/storage/pages";
import { preference } from "../../src/storage/preferences";
import { mixedPage } from "../fixtures/mixed";

test("opening a fresh library and reopening its catalogue requires no item store reads", async () => {
  const db = await testDatabase();
  expect(Array.from(db.objectStoreNames)).toEqual([
    "backgrounds",
    "catalogue",
    "images",
    "items",
    "preferences",
    "revisions",
    "writers",
  ]);
  expect(await listPages(db)).toEqual([]);
  const row = {
    id: "page",
    title: "Bearing vibration",
    editedAt: 1,
    savedAt: 1,
    current: 1,
    previous: null,
    previousTime: null,
    generation: 1,
    deletedAt: null,
    writeId: "first",
  };
  await transact(db, ["catalogue"], "readwrite", (table) =>
    request(table("catalogue").add(row, row.id)),
  );
  db.close();
  const reopened = await openDatabase(db.name);
  const spy = vi.spyOn(reopened, "transaction");
  try {
    expect(await listPages(reopened)).toEqual([row]);
    expect(spy).toHaveBeenCalledExactlyOnceWith(["catalogue"], "readonly");
  } finally {
    reopened.close();
  }
});

test("a version change closes the old connection and a newer database is left intact", async () => {
  const onChange = vi.fn();
  const db = await testDatabase(onChange);
  const upgrade = await request(indexedDB.open(db.name, 3));
  expect(onChange).toHaveBeenCalledOnce();
  expect(() => db.transaction("items")).toThrow();
  await transact(upgrade, ["items"], "readwrite", (table) =>
    request(table("items").add("future data", "test")),
  );
  upgrade.close();
  await expect(openDatabase(db.name)).rejects.toThrow("newer version");
  const newer = await request(indexedDB.open(db.name));
  expect(newer.version).toBe(3);
  expect(await request(newer.transaction("items").objectStore("items").get("test"))).toBe(
    "future data",
  );
  newer.close();
});

test("a blocked upgrade reports the other tab and cancels the late upgrade", async () => {
  const db = await testDatabase(undefined, 1);
  db.onversionchange = null;
  try {
    await expect(openDatabase(db.name, undefined, 2)).rejects.toThrow("Close other NoteSense tabs");
  } finally {
    db.close();
  }
  const reopened = await openDatabase(db.name, undefined, 1);
  expect(reopened.version).toBe(1);
  reopened.close();
});

test("upgrade schema 1 without rewriting white geometry, both saves, locks, preferences or Trash", async () => {
  const db = await testDatabase(undefined, 1);
  const page = mixedPage();
  const view = { selectedLayerId: "findings", centre: { x: 12.5, y: -19 }, zoom: 1.25 };
  const head = {
    id: page.id,
    title: "New title",
    savedAt: 2,
    editedAt: 2,
    generation: 1,
    current: 2,
    previous: 1,
    previousTime: 1,
    writeId: "write-2",
    deletedAt: null,
  };
  const trash = { ...head, id: "deleted", deletedAt: 20, generation: 2 };
  const protectedEntry = { ...head, id: "future" };
  await transact(
    db,
    ["revisions", "catalogue", "items", "preferences"],
    "readwrite",
    async (table) => {
      for (const row of [head, trash, protectedEntry]) {
        table("catalogue").add(row, row.id);
        for (const rev of [1, 2]) {
          const title = rev === 1 ? "Previous" : row.title;
          const document = encodePage({ title, page: { ...page, id: row.id } }, (item, layer) => {
            if (rev === 1) table("items").add(encodeItem(item), [row.id, layer, item.id, 1]);
            return [item.id, 1];
          });
          table("revisions").add(
            {
              document: row.id === "future" ? { ...document, formatVersion: 98 } : document,
              writeId: "write-" + rev,
              savedAt: rev,
            },
            [row.id, rev],
          );
        }
      }
      table("preferences").put(view, ["view", page.id]);
      table("preferences").put(page.id, "last");
    },
  );
  const dump = (d: IDBDatabase) =>
    Promise.all(
      ["items", "revisions", "preferences", "catalogue", "writers"].map(async (name) => {
        const store = d.transaction(name).objectStore(name);
        return Promise.all([request(store.getAllKeys()), request(store.getAll())]);
      }),
    );
  const old = await dump(db);
  db.close();
  const upgraded = await openDatabase(db.name);
  try {
    expect(upgraded.version).toBe(2);
    expect(await dump(upgraded)).toEqual(old);
    expect(await listPages(upgraded)).toContainEqual(trash);
    expect((await readPage(upgraded, page.id)).page).toEqual(page);
    expect((await readPage(upgraded, page.id, "previous")).title).toBe("Previous");
    await expect(readPage(upgraded, "future")).rejects.toThrow(/different version/);
    expect(await preference(upgraded, page.id)).toEqual(view);
    expect(await preference(upgraded)).toBe(page.id);
    await expect(openDatabase(db.name, undefined, 1)).rejects.toThrow(/newer version/);
    expect(await dump(upgraded)).toEqual(old);
  } finally {
    upgraded.close();
  }
});
