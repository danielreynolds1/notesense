import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { page } from "vitest/browser";
import { Library } from "../../src/library/library";
import { selectedRevision } from "../../src/model/background";
import { appendLayer, setLayerLocked, toggleLayer } from "../../src/model/page";
import { project } from "../../src/model/viewport";
import { openDatabase, request, transact } from "../../src/storage/database";
import { localStore } from "../../src/storage/local";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { newId } from "../../src/ui/newId";
import { illustrated, documentPage } from "../fixtures/documentPage";
import { button, canvas } from "./fixtures/selection";
import { savedPages } from "./savedPages";

test("first import waits for measurement, Find document shows the top and Fit ignores a long background", async () => {
  const { library, store } = await savedPages();
  await library.start();
  const first = illustrated();
  const bounds = { ...first.layout.bounds, bottom: 400000 };
  const revision = { ...first, layout: { ...first.layout, bounds } };
  library.beginImport("new")!.confirm({ title: "Long", revision });
  const active = library.active!;
  expect(active.state.pendingFit).toBe("document");
  active.dispatch({ type: "view/resize", size: { width: 300, height: 0 } });
  expect(active.state.pendingFit).toBe("document");
  await render(<LibraryEditor library={library} />);
  await expect.poll(() => active.state.pendingFit).toBeNull();
  const checkEdges = () => {
    const { view } = active.state;
    expect(project(view, { x: bounds.left, y: 0 }).x).toBeCloseTo(24);
    expect(project(view, { x: bounds.right, y: 0 }).x).toBeCloseTo(view.size.width - 24);
    expect(project(view, { x: 0, y: 0 }).y).toBeCloseTo(24);
    expect(project(view, { x: 0, y: bounds.bottom }).y).toBeGreaterThan(view.size.height);
  };
  checkEdges();
  await button("Hide Layer 1").click();
  await expect.poll(() => library.unsafe).toBe(false);
  const saved = await store.read(active.id);
  const notes = active.state.page.layers;
  const history = active.state.history;
  active.dispatch({ type: "view/pan", displacement: { x: 50000, y: 900000 } });
  await button("Find document").click();
  checkEdges();
  await button("Fit visible notes").click();
  expect(active.state.view).toMatchObject({ centre: { x: 0, y: 0 }, zoom: 1 });
  await button("Find document").click();
  await button("Reset view").click();
  expect(active.state.view).toMatchObject({ centre: { x: 0, y: 0 }, zoom: 1 });
  expect(active.state.page.layers).toBe(notes);
  expect(active.state.history).toBe(history);
  expect((await store.read(active.id)).entry).toEqual(saved.entry);
  expect(canvas().element().querySelector("canvas")).toBeTruthy();
  await button("Pages, Long").click();
  await button("New page").click();
  expect(button("Find document").query()).toBeNull();
  expect(page.getByRole("combobox", { name: "Background revision" }).query()).toBeNull();
});

test("a revision-only preference survives reading elsewhere, a narrower editor and stale entries", async () => {
  const { db, store, library, seed } = await savedPages();
  await seed("b", ["B"]);
  const base = appendLayer(documentPage("a"), "top");
  const lesson = setLayerLocked(toggleLayer(base, "notes"), "notes", true);
  const saved = await seed("a", ["A"], lesson);
  await library.start();
  await library.open("a");
  const active = library.active!;
  active.dispatch({ type: "layer/select", id: "notes" });
  active.dispatch({ type: "view/resize", size: { width: 940, height: 700 } });
  active.dispatch({ type: "view/zoom", direction: "in" });
  active.dispatch({ type: "view/pan", displacement: { x: 125, y: 0 } });
  active.flushView();
  const place = {
    selectedLayerId: "notes",
    centre: { x: -100, y: 0 },
    zoom: 1.25,
    revisionId: "three",
  };
  await expect.poll(() => store.preference("a")).toEqual(place);
  active.dispatch({ type: "view/revision", id: "two" });
  active.flushView();
  const expected = { ...place, revisionId: "two" };
  await expect.poll(() => store.preference("a")).toEqual(expected);
  const reopen = () =>
    new Library(async () => localStore(await openDatabase(db.name), newId), newId);
  const reader = reopen();
  try {
    await reader.start();
    expect(reader.active!.id).toBe("a");
    expect(reader.active!.readOnly).toBe(true);
    reader.active!.dispatch({ type: "view/revision", id: "one" });
    reader.active!.dispatch({ type: "view/document" });
    reader.active!.dispatch({ type: "view/resize", size: { width: 320, height: 240 } });
    reader.flush();
    expect(reader.active!.state.revisionId).toBe("one");
    expect(reader.active!.state.view.zoom).not.toBe(1.25);
  } finally {
    await reader.close();
  }
  expect(active.state.revisionId).toBe("two");
  expect(await store.preference("a")).toEqual(expected);
  expect((await store.read("a")).entry).toEqual(saved.entry);
  await library.open("b");
  await active.releasing;
  for (const revisionId of ["two", "lost"]) {
    await transact(db, ["preferences"], "readwrite", async (table) => {
      table("preferences").put("a", "last");
      await request(table("preferences").put({ ...expected, revisionId }, ["view", "a"]));
    });
    const writer = reopen();
    try {
      await writer.start();
      expect(writer.active!.readOnly).toBe(false);
      const size = { width: 360, height: 320 };
      writer.active!.dispatch({ type: "view/resize", size });
      const state = writer.active!.state;
      expect(state.view).toEqual({ centre: place.centre, zoom: place.zoom, size });
      expect(state.selectedLayerId).toBe("notes");
      expect(state.page.layers[0]).toMatchObject({ locked: true, visible: false });
      expect(state.revisionId).toBe(revisionId === "two" ? "two" : "three");
      expect(selectedRevision(state.page.background, state.revisionId)).toBeDefined();
    } finally {
      await writer.close();
    }
  }
});
