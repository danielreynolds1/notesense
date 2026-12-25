import { expect, test, vi } from "vitest";
import { appendRevision, appendStroke, createPage, toggleLayer } from "../../src/model/page";
import { StalePage } from "../../src/storage/catalogue";
import { request, transact } from "../../src/storage/database";
import { readPage, savePage, type Save } from "../../src/storage/pages";
import { illustrated } from "../fixtures/documentPage";
import { sketch } from "../fixtures/sketches";
import { testDatabase } from "./database";

async function fixture() {
  const db = await testDatabase();
  const page = createPage("p", "l", illustrated("r1"));
  const writer = { token: "owner", method: "lease", expiresAt: Date.now() + 30000 };
  await transact(db, ["writers"], "readwrite", (table) =>
    request(table("writers").add(writer, page.id)),
  );
  const save: Save = {
    page,
    title: "Lesson",
    editedAt: 1,
    writeId: "s1",
    token: "owner",
    base: null,
  };
  const first = await savePage(db, save);
  const second = {
    ...save,
    page: appendRevision(page, illustrated("r2")),
    base: first,
    editedAt: 2,
    writeId: "s2",
  };
  return { db, first, second };
}

function keys(db: IDBDatabase, store: string) {
  return request(db.transaction(store).objectStore(store).getAllKeys());
}

test("an append and a batch publish exactly one record per edition and asset across note saves", async () => {
  const { db, first, second } = await fixture();
  const add = vi.spyOn(IDBObjectStore.prototype, "add"),
    put = vi.spyOn(IDBObjectStore.prototype, "put");
  try {
    const pending = savePage(db, second);
    const read = readPage(db, "p");
    const saved = await pending;
    expect((await read).page).toEqual(saved.page);
    expect((await readPage(db, "p", "previous")).page).toEqual(first.page);
    const third = appendRevision(appendRevision(saved.page, illustrated("r3")), illustrated("r4"));
    const batch = await savePage(db, { ...second, base: saved, page: third, writeId: "s3" });
    const withInk = appendStroke(third, "l", sketch);
    const ink = await savePage(db, { ...second, base: batch, page: withInk, writeId: "s4" });
    const hidden = toggleLayer(withInk, "l");
    await savePage(db, { ...second, base: ink, page: hidden, writeId: "s5" });
    expect((await readPage(db, "p")).page).toEqual(hidden);
    for (const table of ["backgrounds", "images"]) {
      expect(
        add.mock.contexts.filter((s) => s instanceof IDBObjectStore && s.name === table),
      ).toHaveLength(3);
      expect(
        put.mock.contexts.filter((s) => s instanceof IDBObjectStore && s.name === table),
      ).toHaveLength(0);
      expect(await keys(db, table)).toHaveLength(4);
    }
    const raw = await request(db.transaction("revisions").objectStore("revisions").get(["p", 5]));
    expect(raw.document.page.background).toEqual({
      kind: "document",
      revisions: ["r1", "r2", "r3", "r4"],
    });
  } finally {
    add.mockRestore();
    put.mockRestore();
  }
});
test("a lost acknowledgement and a stale owner cannot duplicate a background", async () => {
  const { db, second } = await fixture();
  const committed = await savePage(db, second);
  expect((await savePage(db, second)).entry).toEqual(committed.entry);
  await expect(savePage(db, { ...second, token: "lost" })).rejects.toThrow(StalePage);
  await expect(savePage(db, { ...second, writeId: "different" })).rejects.toThrow(StalePage);
  await expect(
    savePage(db, { ...second, base: committed, page: second.base.page, writeId: "prune" }),
  ).rejects.toThrow(StalePage);
  expect(await keys(db, "backgrounds")).toHaveLength(2);
  expect(await keys(db, "images")).toHaveLength(2);
});
test.each(["quota", "interruption"])(
  "roll back every pending resource on %s then retry once",
  async (failure) => {
    const { db, second } = await fixture();
    const base = await savePage(db, second);
    const next = {
      ...second,
      base,
      writeId: "s3",
      page: appendRevision(base.page, illustrated("r3")),
    };
    const original = IDBObjectStore.prototype.add;
    const add = vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(function (
      this: IDBObjectStore,
      value,
      key,
    ) {
      if (this.name === "images" && failure === "quota")
        throw new DOMException("full", "QuotaExceededError");
      const result = original.call(this, value, key);
      if (this.name === "revisions" && failure === "interruption") this.transaction.abort();
      return result;
    });
    try {
      await expect(savePage(db, next)).rejects.toThrow();
    } finally {
      add.mockRestore();
    }
    expect((await readPage(db, "p")).page).toEqual(base.page);
    expect((await readPage(db, "p", "previous")).page).toEqual(second.base.page);
    expect(await keys(db, "backgrounds")).toHaveLength(2);
    expect(await keys(db, "images")).toHaveLength(2);
    expect((await savePage(db, next)).page).toEqual(next.page);
    expect(await keys(db, "images")).toHaveLength(3);
  },
);
