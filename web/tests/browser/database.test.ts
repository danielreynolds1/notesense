import { expect, test, vi } from "vitest";
import { openDatabase, request, transact } from "../../src/storage/database";
import { listPages } from "../../src/storage/catalogue";
import { testDatabase } from "./database";

test("opening a fresh library and reopening its catalogue requires no item store reads", async () => {
  const db = await testDatabase();
  expect(Array.from(db.objectStoreNames)).toEqual([
    "catalogue",
    "items",
    "preferences",
    "revisions",
    "writers",
  ]);
  expect(await listPages(db)).toEqual([]);
  const row = {
    id: "page",
    title: "Algebra",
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
  const upgrade = await request(indexedDB.open(db.name, 2));
  expect(onChange).toHaveBeenCalledOnce();
  expect(() => db.transaction("items")).toThrow();
  await transact(upgrade, ["items"], "readwrite", (table) =>
    request(table("items").add("future data", "test")),
  );
  upgrade.close();
  await expect(openDatabase(db.name)).rejects.toThrow("newer version");
  const newer = await request(indexedDB.open(db.name));
  expect(newer.version).toBe(2);
  expect(await request(newer.transaction("items").objectStore("items").get("test"))).toBe(
    "future data",
  );
  newer.close();
});

test("a blocked upgrade reports the other tab and cancels the late upgrade", async () => {
  const db = await testDatabase();
  db.onversionchange = null;
  try {
    await expect(openDatabase(db.name, undefined, 2)).rejects.toThrow("Close other NoteSense tabs");
  } finally {
    db.close();
  }
  const reopened = await openDatabase(db.name);
  expect(reopened.version).toBe(1);
  reopened.close();
});
