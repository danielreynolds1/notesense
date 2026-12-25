import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { appendRevision, toggleLayer } from "../../src/model/page";
import { documentStores, pageRange, request } from "../../src/storage/database";
import { retention } from "../../src/storage/trash";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { documentPage, illustrated } from "../fixtures/documentPage";
import { savedPages } from "./savedPages";

const button = (name: string) => page.getByRole("button", { name, exact: true });
const counts = (db: IDBDatabase, id: string) =>
  Promise.all(
    documentStores.map((name) =>
      request(db.transaction(name).objectStore(name).count(pageRange(id))),
    ),
  );

test("restore the title and notes while retaining the append, then advance just the recovery save", async () => {
  const { db, store, seed, library } = await savedPages();
  const base = await seed("a", ["Original"], documentPage("a"));
  const { owner } = await store.claim("a");
  const changed = appendRevision(toggleLayer(base.page, "notes"), illustrated("new"));
  const current = await store.save({
    base,
    page: changed,
    title: "Revised",
    editedAt: Date.now(),
    token: owner!.token,
    writeId: "append",
  });
  await owner!.release();
  await render(<LibraryEditor library={library} />);
  await button("Pages, Revised").click();
  await button("Restore previous version").click();
  await expect.element(page.getByText(/All background revisions stay available/)).toBeVisible();
  await userEvent.keyboard("{Escape}");
  expect((await store.read("a")).entry).toEqual(current.entry);
  await button("Restore previous version").click();
  await button("Restore version").click();
  await expect.element(button("Pages, Original")).toBeVisible();
  const restored = await store.read("a");
  expect(restored.page).toEqual({ ...base.page, background: changed.background });
  expect((await store.read("a", "previous")).page).toEqual(current.page);
  expect(await counts(db, "a")).toEqual([4, 2]);
  await button("Add layer").click();
  await expect.poll(() => library.unsafe).toBe(false);
  expect((await store.read("a", "previous")).page).toEqual(restored.page);
  expect((await store.read("a")).page.background).toEqual(changed.background);
  expect(await counts(db, "a")).toEqual([4, 2]);
});

test("Edit a copy owns every edition through Trash restoration and expiry of its source", async () => {
  let time = Date.now();
  const { db, library, store, seed } = await savedPages(() => time);
  const other = await seed("a-more", ["Neighbour"], documentPage("a-more"));
  time++;
  const first = await seed("a", ["First", "Current"], toggleLayer(documentPage("a"), "notes"));
  const { owner } = await store.claim("a");
  try {
    await render(<LibraryEditor library={library} />);
    await button("Edit a copy").click();
    await expect.element(button("Pages, Current (copy)")).toBeVisible();
    await expect.poll(() => library.unsafe).toBe(false);
  } finally {
    await owner?.release();
  }
  const copy = library.active!.id;
  expect(copy).not.toBe("a");
  expect((await store.read(copy)).page).toEqual({ ...first.page, id: copy });
  expect(await counts(db, copy)).toEqual([3, 1]);
  await library.open("a");
  await library.remove(library.activation, library.active!.base!);
  const removed = library.trash.rows()[0]!;
  expect(await counts(db, "a")).toEqual([3, 1]);
  await library.restoreTrash(removed, library.activation);
  expect(library.active!.state.page).toEqual(first.page);
  expect((await store.read("a", "previous")).title).toBe("First");
  await library.remove(library.activation, library.active!.base!);
  const latest = library.trash.rows()[0]!;
  time += retention;
  expect(await store.purge(removed)).toBe(false);
  expect(await store.purge(latest)).toBe(true);
  expect(await counts(db, "a")).toEqual([0, 0]);
  expect((await store.read(copy)).page).toEqual({ ...first.page, id: copy });
  expect((await store.read("a-more")).page).toEqual(other.page);
});
