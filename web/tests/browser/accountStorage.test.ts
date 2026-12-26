import { expect, onTestFinished, test } from "vitest";
import {
  accountName,
  accountStores,
  accountVersion,
  openAccount,
  request,
} from "../../src/storage/database";
import { localStore } from "../../src/storage/local";
import { newId } from "../../src/ui/newId";
import { createPage } from "../../src/model/page";
import { Library } from "../../src/library/library";
import { testDatabase } from "./database";

test("a shared page ID has independent writers, view, last page and content in all three libraries", async () => {
  const owners = [newId(), newId()];
  const local = await testDatabase();
  const accounts = await Promise.all(owners.map((owner) => openAccount(owner)));
  const libraries = [local, ...accounts].map(
    (db, i) =>
      new Library(async () => localStore(db, newId), newId, Date.now, owners[i - 1] ?? null),
  );
  onTestFinished(async () => {
    await Promise.all(libraries.map((library) => library.close()));
    for (const db of accounts) await request(indexedDB.deleteDatabase(db.name));
  });
  expect(local.version).toBe(2);
  expect(local.objectStoreNames).toHaveLength(7);
  for (const db of accounts) {
    expect(db.version).toBe(accountVersion);
    for (const table of accountStores) expect(db.objectStoreNames.contains(table)).toBe(true);
  }
  await Promise.all(libraries.map((library) => library.start()));
  const claims = await Promise.all(libraries.map((library) => library.store!.claim("same")));
  expect(claims.every((c) => c.owner?.current())).toBe(true);
  for (const [index, library] of libraries.entries()) {
    const owner = claims[index]!.owner!;
    const store = library.store!;
    const snapshot = await store.save({
      page: createPage("same", "notes"),
      title: "Book " + index,
      editedAt: 1,
      base: null,
      token: owner.token,
      writeId: newId(),
    });
    await store.remember("same", owner.token, snapshot.entry.generation, {
      zoom: index + 1,
      centre: { x: 0, y: 0 },
      selectedLayerId: "notes",
    });
    if (index === 1) await store.remember("same", owner.token, snapshot.entry.generation, "last");
    await owner.release();
  }
  for (const [index, library] of libraries.entries()) {
    expect(await library.store!.preference()).toBe(index === 1 ? "same" : undefined);
    expect(await library.open("same")).toBe(true);
    expect(library.active?.title).toBe("Book " + index);
    expect(library.active?.state.view.zoom).toBe(index + 1);
    expect(library.active?.readOnly).toBe(false);
  }
});

test("a blocked account upgrade cancels safely and newer records stay intact", async () => {
  const id = newId(),
    name = accountName(id);
  const old = await request(indexedDB.open(name, 1));
  onTestFinished(async () => {
    await request(indexedDB.deleteDatabase(name));
  });
  try {
    await expect(openAccount(id)).rejects.toThrow("Close other NoteSense tabs");
  } finally {
    old.close();
  }
  const future = indexedDB.open(name, accountVersion + 1);
  future.onupgradeneeded = () =>
    future.result.createObjectStore("future").put("newer notes", "keep");
  (await request(future)).close();
  await expect(openAccount(id)).rejects.toThrow("newer version");
  const latest = await request(indexedDB.open(name));
  expect(await request(latest.transaction("future").objectStore("future").get("keep"))).toBe(
    "newer notes",
  );
  latest.close();
});
