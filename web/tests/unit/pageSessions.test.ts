import { expect, onTestFinished, test } from "vitest";
import type { EditorAction } from "../../src/editor/reducer";
import { editTarget } from "../../src/editor/selectors";
import { createPage, setLayerLocked } from "../../src/model/page";
import { deferred, memory, saved, settle } from "../fixtures/library";
import { label, mixedPage } from "../fixtures/mixed";

const a = saved(setLayerLocked({ ...mixedPage(), id: "a" }, "findings", false), "A", 2);
const b = saved(createPage("b", "other"), "B");
async function setup() {
  const f = memory(a, b);
  onTestFinished(() => f.library.close());
  await f.library.start();
  const send = (action: EditorAction) => f.library.dispatch(f.library.activation, action);
  const state = () => f.library.active!.state;
  const stroke = (layerId: string) => {
    send({ type: "layer/select", id: layerId });
    send({ type: "tool/select", tool: "pen" });
    send({ type: "ink/start", id: "dot", layerId, tool: "pen", touch: false });
    send({ type: "ink/draw", id: "dot", points: [{ x: 12, y: 10 }] });
  };
  return { ...f, send, state, stroke };
}

const undo = { type: "history/replay", direction: "undo" } as const;
const redo = { type: "history/replay", direction: "redo" } as const;

test("switches and renames preserve independent Redo stacks and exact item references", async () => {
  const { library, send, state, stroke, store } = await setup();
  stroke("notes");
  const original = state().page.layers[0]!.items.at(-1);
  send({ type: "tool/select", tool: "select" });
  send({ type: "selection/start", layerId: "notes", operation: "select", id: "pick" });
  send({ type: "selection/set", id: "pick", ids: new Set(["dot"]) });
  send({ type: "selection/start", layerId: "notes", operation: "move", id: "move" });
  send({ type: "selection/move", id: "move", delta: { x: 1.5, y: 2 } });
  const moved = state().page.layers[0]!.items.at(-1);
  expect(moved).not.toBe(original);
  send(undo);
  library.rename(library.activation, "Renamed");
  await settle();
  await library.open("b");
  stroke("other");
  const bItem = state().page.layers[0]!.items[0];
  send(undo);
  await settle();
  await library.open("a");
  expect(state().selection).toBeNull();
  expect(state().history.undo).toHaveLength(1);
  expect(state().history.redo).toHaveLength(1);
  expect(state().page.layers[0]!.items.at(-1)).toBe(original);
  send(redo);
  expect(state().page.layers[0]!.items.at(-1)).toBe(moved);
  await library.open("b");
  send(redo);
  expect(state().page.layers[0]!.items[0]).toBe(bItem);
  expect(store.read).toHaveBeenCalledTimes(2);
});

test("Undo can restore a deleted layer after switching away from a failed save and retrying", async () => {
  const { library, store, send, state, records } = await setup();
  const layer = state().page.layers[1];
  store.save.mockRejectedValueOnce(new Error("Full"));
  send({ type: "layer/deleteConfirmed", id: "findings" });
  await settle();
  await library.open("b");
  await library.open("a");
  await library.retry("a");
  await settle();
  send(undo);
  expect(state().page.layers[1]).toBe(layer);
  await settle();
  expect(records.get("a")?.page).toEqual(a.page);
  expect(records.get("b")).toEqual(b);
});

test.each(["replacement", "trash and restore"])(
  "%s only clears the affected history",
  async (change) => {
    const { library, records, stroke, state, makeLibrary } = await setup();
    stroke("notes");
    await settle();
    await library.open("b");
    stroke("other");
    await settle();
    const entry = records.get("a")!;
    records.set(
      "a",
      change === "replacement"
        ? saved(a.page, "Replaced", 7)
        : saved(entry.page, entry.title, entry.revision, 3, entry.entry.writeId),
    );
    await library.open("a");
    expect(state().history).toEqual({ undo: [], redo: [] });
    await library.open("b");
    expect(state().history.undo).toHaveLength(1);
    await library.close();
    const reloaded = makeLibrary();
    onTestFinished(() => reloaded.close());
    await reloaded.start();
    expect(reloaded.active?.state.history).toEqual({ undo: [], redo: [] });
  },
);

test("an erasure, resize and stale deletion confirmation cannot cross an A to B to A switch", async () => {
  const { library, state, send, store } = await setup();
  const first = library.activation;
  send({ type: "layer/select", id: "findings" });
  send({ type: "tool/select", tool: "eraser" });
  send({ type: "ink/start", id: "sweep", tool: "eraser", layerId: "findings", touch: false });
  expect(state().activeEdit?.id).toBe("sweep");
  await library.open("b");
  library.dispatch(first, { type: "ink/erase", id: "sweep", ids: new Set(["highlight"]) });
  await library.open("a");
  const second = library.activation;
  send({ type: "tool/select", tool: "select" });
  send({ type: "selection/start", layerId: "findings", id: "pick", operation: "select" });
  send({ type: "selection/set", id: "pick", ids: new Set(["label"]) });
  send({ type: "selection/start", layerId: "findings", id: "width", operation: "resize" });
  expect(state().activeEdit?.id).toBe("width");
  await library.open("b");
  await library.open("a");
  library.dispatch(second, {
    type: "selection/resize",
    id: "width",
    box: { ...label, bounds: { ...label.bounds, right: 350 } },
  });
  library.dispatch(first, { type: "layer/deleteConfirmed", id: "findings" });
  library.rename(first, "Stale");
  expect(state().page).toEqual(a.page);
  expect(state().selection).toBeNull();
  expect(state().activeEdit).toBeNull();
  expect(store.save).not.toHaveBeenCalled();
});

test("protected selections and Fit scales are independent of fresh dimensions and revision history", async () => {
  const { library, store, send, state, places } = await setup();
  send({ type: "view/resize", size: { width: 881, height: 551 } });
  send({ type: "view/fit" });
  const { centre, zoom } = state().view;
  expect(zoom).not.toBe(1);
  expect(editTarget(state())).toBeUndefined();
  await library.open("b");
  await settle();
  expect(places.get("a")).toEqual({ centre, zoom, selectedLayerId: "hidden" });
  await library.open("a");
  send({ type: "view/resize", size: { width: 270, height: 310 } });
  expect(state().view).toEqual({ centre, zoom, size: { width: 270, height: 310 } });
  expect(editTarget(state())).toBeUndefined();
  await library.open("b");
  places.set("a", { centre, zoom, selectedLayerId: "gone" });
  await library.open("a");
  expect(state().selectedLayerId).toBe("hidden");
  expect(state().view.zoom).toBe(zoom);
  await library.open("b");
  places.set("a", { centre: { x: NaN, y: 8 }, zoom: -1, selectedLayerId: "notes" });
  await library.open("a");
  expect(state().selectedLayerId).toBe("notes");
  expect(state().view).toMatchObject({ centre: { x: 0, y: 0 }, zoom: 1 });
  expect(library.active?.base?.entry).toEqual(a.entry);
  expect(store.save).not.toHaveBeenCalled();
});

test("a remembered locked layer stays selected even outside the normal zoom steps", async () => {
  const { library, places, store } = memory(saved(mixedPage(), "Mixed"));
  onTestFinished(() => library.close());
  places.set("page", { centre: { x: -100, y: 0 }, zoom: 9.375, selectedLayerId: "findings" });
  await library.start();
  expect(library.active!.state.selectedLayerId).toBe("findings");
  expect(library.active!.state.view.zoom).toBe(9.375);
  expect(editTarget(library.active!.state)).toBeUndefined();
  expect(store.save).not.toHaveBeenCalled();
});

test("a slow activation write and a background view flush cannot replace a later last page", async () => {
  const { library, store, places, send } = await setup();
  const gate = deferred<void>();
  store.remember.mockImplementationOnce(async (id) => {
    await gate.promise;
    places.set("last", id);
  });
  await library.open("b");
  send({ type: "view/pan", displacement: { x: 100, y: -3 } });
  await library.open("a");
  gate.resolve();
  await settle();
  expect(places.get("last")).toBe("a");
  expect(places.get("b")).toMatchObject({ centre: { x: -100, y: 3 } });
  expect(store.save).not.toHaveBeenCalled();
});

test("a failed preference flush keeps the latest centre for Retry after leaving and returning", async () => {
  const { library, store, send, state, places } = await setup();
  store.remember.mockRejectedValueOnce(new Error("Busy"));
  send({ type: "view/pan", displacement: { x: -80, y: 12 } });
  library.flush();
  await settle();
  expect(library.active?.viewFailed).toBe(true);
  await library.open("b");
  await library.open("a");
  expect(state().view.centre).toEqual({ x: 80, y: -12 });
  await library.retry("a");
  await settle();
  expect(places.get("a")).toMatchObject({ centre: { x: 80, y: -12 } });
  expect(library.active?.viewFailed).toBe(false);
  expect(store.save).not.toHaveBeenCalled();
});
