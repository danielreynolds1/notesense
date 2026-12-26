import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { pageRange, request, transact } from "../../src/storage/database";
import { readPage } from "../../src/storage/pages";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { savedPages } from "./savedPages";

const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });

test("cancel or confirm a dated rollback, preserve the displaced page and clear only its history", async () => {
  const { library, db, seed } = await savedPages();
  await seed("b", ["Other"]);
  await seed("a", ["One", "Two"]);
  await library.start();
  await library.open("b");
  library.dispatch(library.activation, { type: "layer/add", id: "new" });
  await expect.poll(() => library.unsafe).toBe(false);
  await library.open("a");
  await render(<LibraryEditor library={library} />);
  await button("Add layer").click();
  await expect.poll(() => library.unsafe).toBe(false);
  const previousTime = library.active!.base!.entry.previousTime!;
  const displaced = library.active!.state.page;
  const history = library.active!.state.history;
  await button("Pages, Two").click();
  await expect
    .element(page.getByText("Previous save · " + new Date(previousTime).toLocaleString()))
    .toBeVisible();
  await button("Restore previous version").click();
  await expect.element(button("Cancel")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(button("Restore previous version")).toHaveFocus();
  expect(library.active!.state.history).toBe(history);
  expect((await readPage(db, "a")).revision).toBe(3);
  await button("Restore previous version").click();
  await button("Restore version").click();
  await expect.poll(() => library.active?.base?.revision).toBe(4);
  expect(library.active!.state.history).toEqual({ undo: [], redo: [] });
  expect(library.active!.state.page.layers).toHaveLength(3);
  expect((await readPage(db, "a", "previous")).page).toEqual(displaced);
  expect(
    await request(db.transaction("revisions").objectStore("revisions").getAllKeys(pageRange("a"))),
  ).toEqual([
    ["a", 3],
    ["a", 4],
  ]);
  await library.open("b");
  expect(library.active!.state.history.undo).toHaveLength(1);
});

test("a failed or obsolete rollback leaves the current document and history intact", async () => {
  const { library, store, seed, db } = await savedPages();
  await seed("a", ["A", "B"]);
  await library.start();
  const session = library.active!;
  const obsolete = session.base!;
  session.dispatch({ type: "layer/add", id: "new" });
  await expect.poll(() => library.unsafe).toBe(false);
  const base = session.base!;
  const state = session.state;
  const save = vi.spyOn(store, "save").mockRejectedValueOnce(new Error("Disk full"));
  await library.restorePrevious(library.activation, obsolete);
  expect(save).not.toHaveBeenCalled();
  await library.restorePrevious(library.activation, base);
  expect(library.notice).toContain("Disk full");
  expect(session.state).toBe(state);
  expect((await readPage(db, "a")).entry).toEqual(base.entry);
  expect((await readPage(db, "a", "previous")).title).toBe("B");
});

function original(db: IDBDatabase, id: string) {
  return transact(db, ["revisions", "items", "catalogue"], "readonly", async (table) =>
    Promise.all([
      request(table("catalogue").get(id)),
      request(table("revisions").getAll(pageRange(id))),
      request(table("items").getAll(pageRange(id))),
    ]),
  );
}

test("newer and damaged pages stay protected alongside healthy notes and independent recovery", async () => {
  // Tied timestamps force the damaged neighbour to be visited before Healthy.
  const { library, db, seed } = await savedPages(() => 100);
  await seed("newer", ["Previous", "Future"]);
  await seed("damaged", ["Damaged"]);
  await seed("healthy", ["Healthy"]);
  await transact(db, ["revisions", "items", "preferences"], "readwrite", async (table) => {
    const revisions = table("revisions");
    const latest = await request(revisions.get(["newer", 2]));
    latest.document.formatVersion = 99;
    revisions.put(latest, ["newer", 2]);
    table("items").delete(["damaged", "hidden", "distant", 1]);
    table("preferences").put("newer", "last");
  });
  const future = await original(db, "newer");
  const damaged = await original(db, "damaged");
  await render(<LibraryEditor library={library} />);
  await expect.element(button("Pages, Healthy")).toBeVisible();
  await button("Pages, Healthy").click();
  await expect
    .element(page.getByText(/Future — This page needs a different version/))
    .toBeVisible();
  await button(/^Damaged /).click();
  await expect.element(page.getByText(/No readable previous version/)).toBeVisible();
  expect(library.active?.id).toBe("healthy");
  await button("Recover as a copy").click();
  await expect.element(button("Pages, Previous (recovered)")).toBeVisible();
  await expect.element(button("Save details, Saved locally")).toBeVisible();
  const id = library.active!.id;
  expect(id).not.toBe("newer");
  expect((await readPage(db, id)).page.layers).toEqual(
    (await readPage(db, "newer", "previous")).page.layers,
  );
  expect(await original(db, "newer")).toEqual(future);
  expect(await original(db, "damaged")).toEqual(damaged);
  await library.open("healthy");
  expect(library.active!.title).toBe("Healthy");
});

test("an invalid catalogue row is isolated from healthy notes and can never trigger cleanup", async () => {
  const { db, library, store, seed } = await savedPages();
  await seed("good", ["Healthy"]);
  const entry = await seed("broken", ["Old", "New"]);
  const corrupt = { ...entry.entry, title: null, deletedAt: 1 };
  await transact(db, ["catalogue", "preferences"], "readwrite", async (table) => {
    table("catalogue").put(corrupt, "broken");
    await request(table("preferences").put("broken", "last"));
  });
  await library.start();
  expect(library.active?.title).toBe("Healthy");
  expect(library.unreadable.get("broken")?.message).toContain("damaged");
  expect(library.trash.rows()).toHaveLength(0);
  expect(library.rows()).toHaveLength(2);
  await expect(store.claim("broken")).rejects.toMatchObject({ reason: "damaged" });
  expect(await request(db.transaction("catalogue").objectStore("catalogue").get("broken"))).toEqual(
    corrupt,
  );
  expect(
    await request(db.transaction("revisions").objectStore("revisions").count(pageRange("broken"))),
  ).toBe(2);
});
