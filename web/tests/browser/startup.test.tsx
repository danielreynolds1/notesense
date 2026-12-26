import { expect, onTestFinished, test } from "vitest";
import { render } from "vitest-browser-react";
import { Library } from "../../src/library/library";
import { createPage } from "../../src/model/page";
import { listPages } from "../../src/storage/catalogue";
import { openDatabase } from "../../src/storage/database";
import { preference } from "../../src/storage/preferences";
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
  await expect
    .element(ui.getByRole("status", { name: "Save status" }))
    .toHaveTextContent("Temporary page");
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
  await expect
    .element(ui.getByRole("status", { name: "Save status" }))
    .toHaveTextContent("Storage unavailable");
  const id = library.active!.id;
  await library.retry(id);
  await expect.poll(() => records.get(id)?.page.layers.length).toBe(2);
  expect(records.get("a")).toEqual(notes[0]);
});

test("the two-page walkthrough reopens the last active page and camera from a new connection", async () => {
  const db = await testDatabase();
  const library = new Library(async () => localStore(db, newId), newId);
  const ui = await render(<LibraryEditor library={library} />);
  const button = (name: string | RegExp) => ui.getByRole("button", { name, exact: true });
  const savedLocally = () => expect.element(button("Save details, Saved locally")).toBeVisible();
  async function namePage(title: string) {
    await button(/^Pages, /).click();
    await button("Rename page").click();
    await ui.getByRole("textbox", { name: "Page title" }).fill(title);
    await button("Rename").click();
    await button("Close pages").click();
    await savedLocally();
  }
  await namePage("Bearing vibration");
  await button("Add layer").click();
  await button("Pen").click();
  await ui.getByRole("application").click();
  await savedLocally();
  const vibrationId = library.active!.id;
  await button("Pages, Bearing vibration").click();
  await button("New page").click();
  await savedLocally();
  await namePage("Thermal survey");
  const thermalId = library.active!.id;
  await button("Zoom in").click();
  const canvas = ui.getByRole("application").element() as HTMLElement;
  canvas.focus();
  canvas.dispatchEvent(
    new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true, cancelable: true }),
  );
  const view = library.active!.state.view;
  expect(view.zoom).toBe(1.25);
  expect(view.centre.x).not.toBe(0);
  await button("Pages, Thermal survey").click();
  await ui.getByRole("searchbox").fill("VIB");
  await button(/^Bearing vibration /).click();
  await savedLocally();
  await expect.poll(() => library.active?.id).toBe(vibrationId);
  expect(library.active?.state.page.layers[1]?.items).toHaveLength(1);
  await button("Pages, Bearing vibration").click();
  await button(/^Thermal survey /).click();
  await expect.poll(() => preference(db)).toBe(thermalId);
  await ui.unmount();
  await library.close();
  const reopened = new Library(async () => localStore(await openDatabase(db.name), newId), newId);
  try {
    await reopened.start();
    expect(reopened.active?.id).toBe(thermalId);
    expect(reopened.active?.state.view).toMatchObject({ centre: view.centre, zoom: 1.25 });
    expect(reopened.active?.state.tools.selected).toBe("pan");
    expect(reopened.rows()).toHaveLength(2);
  } finally {
    await reopened.close();
  }
});
