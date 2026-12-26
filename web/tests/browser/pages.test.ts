import { expect, test } from "vitest";
import { appendStroke, createPage, eraseStrokes, toggleLayer } from "../../src/model/page";
import { listPages, StalePage, type Writer } from "../../src/storage/catalogue";
import { request, transact } from "../../src/storage/database";
import { readPage, savePage, type Save } from "../../src/storage/pages";
import { mixedPage, line } from "../fixtures/mixed";
import { testDatabase } from "./database";

async function fixture() {
  const db = await testDatabase();
  const page = mixedPage();
  const token = "owner";
  const writer: Writer = { token, method: "lease", expiresAt: Date.now() + 30_000 };
  await transact(db, ["writers"], "readwrite", (table) =>
    request(table("writers").add(writer, page.id)),
  );
  const create: Save = {
    base: null,
    token,
    page,
    title: "Bearing vibration",
    editedAt: 100,
    writeId: "one",
  };
  const first = await savePage(db, create);
  const second: Save = {
    ...create,
    base: first,
    writeId: "two",
    title: "Thermal survey",
    editedAt: 200,
    page: appendStroke(page, "notes", { ...line, id: "extra" }),
  };
  return { db, create, first, second, id: page.id };
}

function keys(db: IDBDatabase, name: "items" | "revisions") {
  return request(db.transaction(name).objectStore(name).getAllKeys());
}

test("incremental commits publish complete, consistently ordered pages and reuse unchanged payloads", async () => {
  const { db, first, second, id } = await fixture();
  expect(await keys(db, "items")).toHaveLength(4);
  const added = await savePage(db, second);
  expect(await keys(db, "items")).toHaveLength(5);
  expect(await keys(db, "items")).toContainEqual([id, "notes", "extra", 2]);
  const hidden = toggleLayer(second.page, "findings");
  const writing = savePage(db, { ...second, base: added, page: hidden, writeId: "three" });
  const read = readPage(db, id);
  const saved = await writing;
  expect(await read).toMatchObject({ page: hidden, entry: saved.entry });
  expect(await keys(db, "items")).toHaveLength(5);
  expect(await keys(db, "revisions")).toEqual([
    [id, 2],
    [id, 3],
  ]);
  const reopened = await readPage(db, id);
  expect(reopened.page).toEqual(hidden);
  expect((await readPage(db, id, "previous")).page).toEqual(added.page);
  expect((await listPages(db))[0]).toMatchObject({
    title: "Thermal survey",
    editedAt: 200,
    previousTime: added.entry.savedAt,
  });
  expect(first.page).toEqual(mixedPage());
});

test("an update cannot create a page, reset an existing ID or reuse a retired lifecycle", async () => {
  const { db, create, first, second, id } = await fixture();
  await expect(savePage(db, { ...create, writeId: "fresh" })).rejects.toThrow(StalePage);
  await expect(savePage(db, { ...second, token: "other" })).rejects.toThrow(StalePage);
  await expect(savePage(db, { ...second, page: createPage("missing", "n") })).rejects.toThrow(
    StalePage,
  );
  for (const [deletedAt, generation] of [
    [1, 2],
    [null, 3],
  ] as const) {
    await transact(db, ["catalogue"], "readwrite", (table) =>
      request(table("catalogue").put({ ...first.entry, deletedAt, generation }, id)),
    );
    await expect(savePage(db, second)).rejects.toThrow(StalePage);
    await expect(savePage(db, create)).rejects.toThrow(StalePage);
  }
  await transact(db, ["catalogue"], "readwrite", (table) => request(table("catalogue").delete(id)));
  await expect(savePage(db, second)).rejects.toThrow(StalePage);
  await transact(db, ["writers"], "readwrite", (table) => request(table("writers").delete(id)));
  await expect(savePage(db, create)).rejects.toThrow(StalePage);
  expect(await listPages(db)).toEqual([]);
});

test("reclaim only payloads unused by both revisions, including after a fresh read", async () => {
  const { db, second, id } = await fixture();
  const added = await savePage(db, second);
  const page = eraseStrokes(added.page, "notes", new Set(["line"]));
  await savePage(db, { ...second, base: added, page, writeId: "three" });
  expect(await keys(db, "items")).toHaveLength(5);
  const reopened = await readPage(db, id);
  await savePage(db, {
    ...second,
    base: reopened,
    page: reopened.page,
    title: "Renamed",
    writeId: "four",
  });
  expect(await keys(db, "items")).toHaveLength(4);
  expect(await keys(db, "items")).not.toContainEqual([id, "notes", "line", 1]);
  expect(await keys(db, "revisions")).toEqual([
    [id, 3],
    [id, 4],
  ]);
  expect((await readPage(db, id, "previous")).page).toEqual(page);
});

test("an error after adding items and retiring a revision aborts the entire save", async () => {
  const { db, second, id, first } = await fixture();
  const added = await savePage(db, second);
  const existing = await keys(db, "items");
  // Force the revision add to fail after its preceding requests have run.
  await transact(db, ["revisions"], "readwrite", (table) =>
    request(table("revisions").add("occupied", [id, 3])),
  );
  const page = appendStroke(second.page, "notes", { ...line, id: "pending" });
  await expect(
    savePage(db, { ...second, base: added, title: "Lost", page, writeId: "three" }),
  ).rejects.toMatchObject({ name: "ConstraintError" });
  expect(await keys(db, "items")).toEqual(existing);
  expect((await readPage(db, id)).entry).toEqual(added.entry);
  expect((await readPage(db, id, "previous")).page).toEqual(first.page);
});

test("a missing item or an invalid layer reference protects the head independently of the prior version", async () => {
  const { db, second, id, first } = await fixture();
  await savePage(db, second);
  await transact(db, ["items"], "readwrite", (table) =>
    request(table("items").delete([id, "notes", "extra", 2])),
  );
  await expect(readPage(db, id)).rejects.toMatchObject({ reason: "damaged" });
  expect((await readPage(db, id, "previous")).page).toEqual(first.page);
  await transact(db, ["items"], "readwrite", (table) =>
    request(table("items").put({ ...line, id: "extra" }, [id, "findings", "extra", 2])),
  );
  await expect(readPage(db, id)).rejects.toMatchObject({ reason: "damaged" });
});

test("a lost acknowledgement is idempotent and a stale base cannot advance either version", async () => {
  const { db, second, id } = await fixture();
  const before = await savePage(db, second);
  const retry = await savePage(db, second);
  expect(retry.entry).toEqual(before.entry);
  await expect(savePage(db, { ...second, writeId: "other" })).rejects.toThrow(StalePage);
  expect(await keys(db, "revisions")).toEqual([
    [id, 1],
    [id, 2],
  ]);
  expect(await keys(db, "items")).toHaveLength(5);
  expect((await readPage(db, id)).entry).toEqual(before.entry);
});
