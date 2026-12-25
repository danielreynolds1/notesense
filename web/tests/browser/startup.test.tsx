import { expect, onTestFinished, test } from "vitest";
import { render } from "vitest-browser-react";
import { Library } from "../../src/library/library";
import { createPage } from "../../src/model/page";
import { listPages } from "../../src/storage/catalogue";
import { localStore } from "../../src/storage/local";
import { readPage, type Snapshot } from "../../src/storage/pages";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { newId } from "../../src/ui/newId";
import { deferred, memory, saved } from "../fixtures/library";
import { testDatabase } from "./database";

test("an automatic blank leaves the catalogue empty and an explicit blank persists immediately", async () => {
  const db = await testDatabase();
  const library = new Library(async () => localStore(db, newId), newId);
  onTestFinished(() => library.close());
  const ui = await render(<LibraryEditor library={library} />);
  await expect.element(ui.getByRole("application")).toBeVisible();
  const blank = library.active!.id;
  expect(await listPages(db)).toEqual([]);
  library.create();
  await expect.poll(() => library.unsafe).toBe(false);
  const [entry] = await listPages(db);
  expect(entry?.id).not.toBe(blank);
  expect(entry?.title).toBe("Untitled page");
  expect((await readPage(db, entry!.id)).page.layers[0]?.items).toEqual([]);
  expect(library.rows()).toHaveLength(1);
});

const notes = ["a", "b", "c"].map((id, i) => saved(createPage(id, id + "1"), id, 3 - i));

test("a missing last page falls back to the most recent and a slow open cannot steal focus", async () => {
  const { library, store, places } = memory(...notes);
  onTestFinished(() => library.close());
  places.set("last", "missing");
  await render(<LibraryEditor library={library} />);
  await expect.poll(() => library.active?.id).toBe("a");
  const slow = deferred<Snapshot>();
  store.read.mockReturnValueOnce(slow.promise);
  const wait = library.open("b");
  await expect.poll(() => store.read.mock.calls.length).toBe(2);
  await library.open("c");
  library.rename(library.activation, "Newer");
  slow.resolve(notes[1]!);
  await wait;
  expect(library.active?.title).toBe("Newer");
  expect(places.get("last")).toBe("c");
  expect(store.save).toHaveBeenCalledOnce();
});

test("a separate page can be started during a slow first read without overwriting it", async () => {
  const { library, store, records } = memory(...notes);
  onTestFinished(() => library.close());
  const slow = deferred<Snapshot>();
  store.read.mockReturnValueOnce(slow.promise);
  const ui = await render(<LibraryEditor library={library} />);
  await expect.poll(() => store.read.mock.calls.length).toBe(1);
  await ui.getByRole("button", { name: "Start a separate page" }).click();
  slow.resolve(notes[0]!);
  await library.start();
  await expect.element(ui.getByRole("application")).toBeVisible();
  expect(library.active!.id).not.toBe("a");
  expect(records.get("a")).toEqual(notes[0]);
});

test("storage denial leaves an editable temporary page and keeps later edits on reconnect", async () => {
  const { library, connect, records } = memory(...notes);
  onTestFinished(() => library.close());
  connect.mockRejectedValueOnce(new Error("Permission denied"));
  const ui = await render(<LibraryEditor library={library} />);
  await ui.getByRole("button", { name: "Add layer" }).click();
  expect(library.unavailable).toBe("Permission denied");
  const id = library.active!.id;
  await library.retry(id);
  await expect.poll(() => records.get(id)?.page.layers.length).toBe(2);
  expect(records.get("a")).toEqual(notes[0]);
});
