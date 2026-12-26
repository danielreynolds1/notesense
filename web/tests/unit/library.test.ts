import { expect, onTestFinished, test } from "vitest";
import { createPage } from "../../src/model/page";
import type { Snapshot } from "../../src/storage/pages";
import { deferred, memory, saved, settle } from "../fixtures/library";
import { mixedPage, label } from "../fixtures/mixed";

const a = saved({ ...mixedPage(), id: "a" }, "Bearing vibration", 7);
const b = saved(createPage("b", "b1"), "Thermal survey", 4);

function setup() {
  const fixture = memory(a, b);
  onTestFinished(() => fixture.library.close());
  return fixture;
}

test("starting twice hydrates one saved page with no edit or duplicate connection", async () => {
  const { library, store, connect } = setup();
  await Promise.all([library.start(), library.start()]);
  expect(connect).toHaveBeenCalledOnce();
  expect(store.read).toHaveBeenCalledOnce();
  expect(store.save).not.toHaveBeenCalled();
  expect(library.active?.state.page).toEqual(a.page);
  expect(library.active?.dirty).toBe(false);
  expect(library.unsafe).toBe(false);
});

test("only changes to the committed document or title save, including locks, visibility and replay", async () => {
  const { library, store } = setup();
  await library.start();
  const visit = library.activation;
  const send = library.dispatch.bind(library, visit);
  send({ type: "layer/select", id: "notes" });
  send({ type: "view/zoom", direction: "in" });
  send({ type: "history/replay", direction: "undo" });
  send({ type: "tool/select", tool: "pen" });
  const begin = {
    type: "ink/start",
    layerId: "notes",
    tool: "pen",
    touch: false,
    id: "dot",
  } as const;
  send(begin);
  send({ type: "ink/cancel", id: "dot" });
  library.rename(visit, " Bearing vibration ");
  expect(store.save).not.toHaveBeenCalled();
  send(begin);
  send({ type: "ink/draw", id: "dot", points: [{ x: -2.5, y: 10 }] });
  expect(store.save).toHaveBeenCalledTimes(1);
  await settle();
  send({ type: "layer/lock", id: "notes", locked: true });
  expect(store.save).toHaveBeenCalledTimes(2);
  await settle();
  send({ type: "history/replay", direction: "undo" });
  expect(store.save).toHaveBeenCalledTimes(2);
  send({ type: "layer/lock", id: "notes", locked: false });
  await settle();
  send({ type: "history/replay", direction: "undo" });
  await settle();
  send({ type: "history/replay", direction: "redo" });
  await settle();
  send({ type: "layer/toggle", id: "hidden" });
  await settle();
  library.rename(visit, "  Run 2   ");
  expect(store.save).toHaveBeenCalledTimes(7);
  expect(store.save.mock.calls.at(-1)?.[0].title).toBe("Run 2");
  await settle();
  send({ type: "layer/lock", id: "findings", locked: false });
  await settle();
  send({ type: "layer/select", id: "findings" });
  send({ type: "tool/select", tool: "text" });
  send({ type: "text/start", layerId: "findings", id: "input", at: { x: 60, y: 40 } });
  const original = library.active!.state.text!.original;
  expect(original).toEqual(label);
  send({ type: "text/finish", id: "input", box: original });
  expect(store.save).toHaveBeenCalledTimes(8);
});

test("edits 8, 9 and 10 coalesce against 8, isolate B and retain the newest edit after failure", async () => {
  const { library, store, persist, released, records } = setup();
  const first = deferred<Snapshot>();
  const next = deferred<Snapshot>();
  store.save.mockReturnValueOnce(first.promise).mockReturnValueOnce(next.promise);
  await library.start();
  const page = library.active!;
  const visit = library.activation;
  library.rename(visit, "Eight");
  library.dispatch(visit, { type: "layer/toggle", id: "findings" });
  library.rename(visit, "Ten");
  expect(store.save).toHaveBeenCalledTimes(1);
  const eight = store.save.mock.calls[0]![0];
  expect(eight.base?.revision).toBe(7);
  await library.open("b");
  expect(library.active?.dirty).toBe(false);
  expect(library.unsafe).toBe(true);
  expect(released.has("a")).toBe(false);
  first.resolve(persist(eight));
  await settle();
  expect(store.save).toHaveBeenCalledTimes(2);
  const ten = store.save.mock.calls[1]![0];
  expect(ten.base?.revision).toBe(8);
  expect(ten.title).toBe("Ten");
  expect(ten.page.layers[1]?.visible).toBe(false);
  expect(page.dirty).toBe(true);
  next.reject(new DOMException("Full", "QuotaExceededError"));
  await settle();
  first.resolve(a);
  expect(page.failure).toContain("full");
  expect(library.active?.title).toBe("Thermal survey");
  expect(library.active?.failure).toBeNull();
  expect(records.get("a")?.title).toBe("Eight");
  await library.open("a");
  expect(library.active).toBe(page);
  library.rename(library.activation, "Eleven");
  expect(store.save).toHaveBeenCalledTimes(2);
  await library.open("b");
  await library.retry("a");
  await settle();
  expect(records.get("a")).toMatchObject({
    title: "Eleven",
    entry: { current: 9, previous: 8, editedAt: page.editedAt },
  });
  expect(released.has("a")).toBe(true);
  expect(library.active?.id).toBe("b");
  expect(library.unsafe).toBe(false);
});

test("retry recognises a committed write with a lost acknowledgement before submitting later changes", async () => {
  const { library, store, persist, records } = setup();
  await library.start();
  store.save.mockImplementationOnce(async (input) => {
    persist(input);
    throw new Error("Disconnected");
  });
  library.rename(library.activation, "Committed");
  await settle();
  library.rename(library.activation, "Latest");
  await library.retry("a");
  await settle();
  expect(store.save).toHaveBeenCalledTimes(2);
  expect(store.save.mock.calls[1]![0].base?.revision).toBe(8);
  expect(records.get("a")?.entry).toMatchObject({ current: 9, previous: 8, title: "Latest" });
  expect(library.unsafe).toBe(false);
});

test("when a retry detects replacement, transfer local changes to an independent copy", async () => {
  const { library, store, records } = setup();
  await library.start();
  store.save.mockRejectedValueOnce(new Error("Connection lost"));
  library.rename(library.activation, "Local");
  await settle();
  records.set("a", saved(a.page, "External", 8));
  await library.retry("a");
  await settle();
  expect(library.active?.readOnly).toBe(true);
  expect(library.unsafe).toBe(true);
  await library.copy("a", library.activation);
  await settle();
  expect(records.get("a")?.title).toBe("External");
  expect(library.active?.title).toBe("Local (copy)");
  expect(records.get(library.active!.id)?.page.layers).toEqual(a.page.layers);
  expect(library.active?.state.history.undo).toHaveLength(0);
  expect(library.unsafe).toBe(false);
});

test("temporary pages reconnect without replacing saved pages or changing focus", async () => {
  const { library, connect, records } = setup();
  connect.mockRejectedValueOnce(new Error("Blocked"));
  await library.start();
  expect(library.unavailable).toContain("Blocked");
  const temporary = library.active!;
  library.rename(library.activation, "Offline");
  library.create("Other");
  expect(library.unsafe).toBe(true);
  await library.retry(temporary.id);
  await settle();
  expect(library.rows().map((row) => row.title)).toEqual([
    "Other",
    "Offline",
    "Bearing vibration",
    "Thermal survey",
  ]);
  expect(records.get("a")).toEqual(a);
  expect(library.active?.title).toBe("Other");
  await library.retry(library.active!.id);
  await settle();
  expect(library.unsafe).toBe(false);
});
