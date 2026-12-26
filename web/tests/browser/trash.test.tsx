import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { StalePage, type Entry } from "../../src/storage/catalogue";
import { pageRange, request } from "../../src/storage/database";
import { readPage, savePage } from "../../src/storage/pages";
import { preference, remember } from "../../src/storage/preferences";
import { changeTrash, purgePage, retention } from "../../src/storage/trash";
import { claimPage } from "../../src/storage/writers";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { newId } from "../../src/ui/newId";
import { savedPages } from "./savedPages";

const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const list = () => button(/^Pages, /);
const remove = () => button("Move to Trash");

async function change(db: IDBDatabase, entry: Entry, now: () => number) {
  const token = newId();
  const { owner } = await claimPage(db, entry.id, token, now);
  try {
    return await changeTrash(
      db,
      entry,
      token,
      entry.deletedAt === null ? "remove" : "restore",
      now,
    );
  } finally {
    await owner?.release();
  }
}

test("named removal focuses Cancel, distinguishes duplicates, selects the next page and restores the same ID", async () => {
  let time = 100;
  const { db, library, seed } = await savedPages(() => time);
  await seed("old", ["Older"]);
  time += 20;
  await seed("b-shared", ["Bearing vibration"]);
  time += 20;
  const first = await seed("a-shared", ["First", "Bearing vibration"]);
  await render(<LibraryEditor library={library} />);
  await list().click();
  await remove().click();
  const confirmation = page.getByRole("dialog", { name: /Move “Bearing vibration”/ });
  await expect.element(confirmation).toBeVisible();
  expect(confirmation.element().textContent).toContain("#a-shared");
  expect(confirmation.element().textContent).toContain("30 days");
  await expect.element(button("Cancel")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(remove()).toHaveFocus();
  expect(library.trash.rows()).toHaveLength(0);
  await remove().click();
  await confirmation.getByRole("button", { name: "Move to Trash" }).click();
  await expect.poll(() => library.active?.id).toBe("b-shared");
  expect(library.rows("bearing vibration").map((row) => row.id)).toEqual(["b-shared"]);
  await list().click();
  await page.getByText("Trash (1)").click();
  await expect
    .element(page.getByText("Expires " + new Date(time + retention).toLocaleString()))
    .toBeVisible();
  await button("Restore Bearing vibration").click();
  await expect.poll(() => library.active?.id).toBe("a-shared");
  expect(library.active?.state.history.undo).toHaveLength(0);
  expect((await readPage(db, first.page.id)).page).toEqual(first.page);
  expect((await readPage(db, first.page.id, "previous")).title).toBe("First");
  expect(library.trash.rows()).toHaveLength(0);
});

test("an unsaved page, a stale confirmation or a failed Trash transaction never deactivates the page", async () => {
  const { store, library, seed } = await savedPages();
  await seed("a", ["Bearing vibration"]);
  await library.start();
  const visit = library.activation;
  const first = library.active!.base!;
  vi.spyOn(store, "save").mockRejectedValueOnce(new Error("Full"));
  library.rename(visit, "New title");
  await expect.poll(() => library.active?.failure).toBe("Full");
  await library.remove(visit, first);
  expect(library.active?.id).toBe("a");
  await library.retry("a");
  await expect.poll(() => library.unsafe).toBe(false);
  await library.remove(visit, first);
  expect(library.active?.title).toBe("New title");
  const base = library.active!.base!;
  vi.spyOn(store, "trash").mockRejectedValueOnce(new Error("Interrupted"));
  await library.remove(visit, base);
  expect(library.active?.id).toBe("a");
  expect(library.trash.rows()).toHaveLength(0);
  await library.remove(visit, base);
  expect(library.active?.title).toBe("Untitled page");
  expect(library.active?.base).toBeNull();
  expect(library.trash.rows()).toHaveLength(1);
  expect(await store.preference()).not.toBe("a");
});

test("restore is conditional on the exact deletion, including a delayed purge and repeated removal", async () => {
  let time = 100;
  const now = () => time;
  const { db, store, seed } = await savedPages(now);
  const base = await seed("a", ["One", "Two"]);
  await expect(store.trash(base.entry, "stale", "remove")).rejects.toThrow(StalePage);
  const first = await change(db, base.entry, now);
  time += retention - 1;
  expect(await purgePage(db, first, now)).toBe(false);
  const restored = await change(db, first, now);
  expect(restored.id).toBe("a");
  expect(restored.generation).toBe(3);
  time++;
  expect(await purgePage(db, first, now)).toBe(false);
  const second = await change(db, restored, now);
  expect(second.deletedAt).toBe(time);
  expect(await purgePage(db, first, now)).toBe(false);
  time += retention;
  await expect(change(db, second, now)).rejects.toThrow("30-day expiry");
  expect(await purgePage(db, first, now)).toBe(false);
  expect(await purgePage(db, second, now)).toBe(true);
  await expect(
    savePage(
      db,
      { base, token: "stale", page: base.page, title: "Stale", editedAt: time, writeId: newId() },
      now,
    ),
  ).rejects.toThrow(StalePage);
  expect(await store.lookup("a")).toBeUndefined();
});

test("on startup after a long absence hide expired pages, retry failed cleanup and retain younger versions", async () => {
  let time = 50;
  const now = () => time;
  const { db, library, store, seed } = await savedPages(now);
  for (const id of ["old", "recent"]) {
    const base = await seed(id, ["First", "Second"]);
    const { owner } = await store.claim(id);
    await remember(
      db,
      id,
      owner!.token,
      1,
      { centre: { x: 0, y: 0 }, zoom: 1, selectedLayerId: "notes" },
      now,
    );
    await store.trash(base.entry, owner!.token, "remove");
    await owner!.release();
    time += retention / 3;
  }
  time = 50 + retention;
  const purge = vi
    .spyOn(store, "purge")
    .mockRejectedValueOnce(new Error("Temporary storage error"));
  await library.start();
  expect(library.trash.rows().map((row) => row.id)).toEqual(["recent"]);
  expect(purge).toHaveBeenCalledOnce();
  expect(await store.lookup("old")).toBeTruthy();
  await library.resume();
  await expect.poll(() => store.lookup("old")).toBeUndefined();
  for (const table of ["items", "revisions"]) {
    const count = (id: string) =>
      request(db.transaction(table).objectStore(table).count(pageRange(id)));
    expect(await count("old")).toBe(0);
    expect(await count("recent")).toBe(table === "items" ? 4 : 2);
  }
  expect(await preference(db, "old")).toBeUndefined();
  expect(await preference(db, "recent")).toBeDefined();
  expect(
    await request(db.transaction("writers").objectStore("writers").get("old")),
  ).toBeUndefined();
});

test("a page expires while the tab stays open at its own 720 hour deadline", async () => {
  let time = 5;
  const { library, db, seed, store } = await savedPages(() => time);
  const snapshot = await seed("a", ["A"]);
  const deleted = await change(db, snapshot.entry, () => time);
  time += retention - 1;
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    await library.start();
    expect(library.trash.rows()).toEqual([deleted]);
    time++;
    await vi.advanceTimersByTimeAsync(1);
    expect(library.trash.rows()).toHaveLength(0);
    expect(await store.lookup("a")).toBeUndefined();
  } finally {
    library.trash.stop();
    vi.useRealTimers();
  }
});

test("a returning reader stops listing a page moved to Trash by its writer", async () => {
  let time = 1;
  const { library, seed, store } = await savedPages(() => time);
  await seed("other", ["Thermal survey"]);
  time++;
  const active = await seed("a", ["Bearing vibration"]);
  const { owner } = await store.claim("a");
  try {
    await library.start();
    expect(library.active?.readOnly).toBe(true);
    await store.trash(active.entry, owner!.token, "remove");
    await library.resume();
    expect(library.active?.id).toBe("other");
    expect(library.rows("Bearing vibration")).toEqual([]);
    expect(library.trash.rows().map((row) => row.id)).toEqual(["a"]);
  } finally {
    await owner?.release();
  }
});
