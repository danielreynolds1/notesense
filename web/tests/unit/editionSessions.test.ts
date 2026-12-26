import { expect, onTestFinished, test } from "vitest";
import { createPage } from "../../src/model/page";
import { editions } from "../../src/storage/editions";
import { documentPage, illustrated } from "../fixtures/documentPage";
import { memory, deferred, saved, settle } from "../fixtures/library";
import type { Snapshot } from "../../src/storage/pages";
import type { EditorAction } from "../../src/editor/reducer";

const preview = (id: string) => ({ title: "Bearing vibration", revision: illustrated(id) });
async function setup() {
  const f = memory(saved(documentPage("a"), "A", 3), saved(createPage("b", "n"), "B"));
  onTestFinished(() => f.library.close());
  await f.library.start();
  const send = (a: EditorAction) => f.library.dispatch(f.library.activation, a);
  return { ...f, send };
}
test("only the accepted attempt creates a page and saves its first edition without a stroke", async () => {
  const { library, store } = await setup();
  const first = library.beginImport("new")!;
  const next = library.beginImport("new")!;
  expect(first.confirm(preview("one"))).toBe(false);
  expect(store.save).not.toHaveBeenCalled();
  expect(next.confirm(preview("one"))).toBe(true);
  expect(next.confirm(preview("one"))).toBe(false);
  await settle();
  expect(store.save).toHaveBeenCalledOnce();
  const session = library.active!;
  expect(session.title).toBe("Bearing vibration");
  expect(session.state.page.layers).toMatchObject([{ items: [], locked: false, visible: true }]);
  expect(session.state.tools.selected).toBe("pan");
  expect(session.base?.page).toBe(session.state.page);
  expect(editionIds(session.base)).toEqual(["one"]);
  expect(library.rows()).toHaveLength(3);
});
function editionIds(snapshot: Snapshot | null | undefined) {
  return snapshot ? editions(snapshot.page.background).map((r) => r.id) : [];
}
test("a late acknowledgement cannot lose another append or attachment on a page left behind", async () => {
  const { library, store, records, persist, send } = await setup();
  const first = deferred<Snapshot>();
  store.save.mockReturnValueOnce(first.promise);
  const active = library.active!;
  expect(library.beginImport("revision")!.confirm(preview("four"))).toBe(true);
  expect(library.beginImport("revision")!.confirm(preview("five"))).toBe(true);
  send({ type: "tool/select", tool: "select" });
  send({ type: "selection/start", operation: "select", id: "pick", layerId: "notes" });
  send({ type: "selection/set", id: "pick", ids: new Set(["sketch"]) });
  send({
    type: "selection/attach",
    selection: active.state.selection!,
    revisionId: "five",
    key: null,
  });
  expect(store.save).toHaveBeenCalledOnce();
  await library.open("b");
  expect(active.dirty).toBe(true);
  first.resolve(persist(store.save.mock.calls[0]![0]));
  await settle();
  expect(store.save).toHaveBeenCalledTimes(2);
  expect(editionIds(records.get("a"))).toEqual(["one", "two", "three", "four", "five"]);
  expect(records.get("a")?.page.layers[0]?.items.at(-1)?.binding).toBeUndefined();
  expect(active.dirty).toBe(false);
  expect(library.active?.id).toBe("b");
});
test("browsing, cancelled previews and stale confirmations never edit, retry retains a complete append", async () => {
  const { library, store, records, send } = await setup();
  const original = library.active!;
  const time = original.editedAt;
  const visit = library.beginImport("revision")!;
  send({ type: "view/revision", id: "one" });
  send({ type: "view/revision", id: "three" });
  expect(visit.confirm(preview("lost"))).toBe(false);
  const cancel = library.beginImport("revision")!;
  cancel.cancel();
  expect(cancel.confirm(preview("lost"))).toBe(false);
  expect(store.save).not.toHaveBeenCalled();
  expect(original.editedAt).toBe(time);
  store.save.mockRejectedValueOnce(new DOMException("full", "QuotaExceededError"));
  library.beginImport("revision")!.confirm(preview("four"));
  await settle();
  expect(original.dirty).toBe(true);
  expect(original.failure).toMatch(/full/);
  expect(editionIds(records.get("a"))).toHaveLength(3);
  await library.retry("a");
  await settle();
  expect(editionIds(records.get("a"))).toHaveLength(4);
  expect(records.get("a")?.title).toBe("A");
  expect(original.dirty).toBe(false);
});
test("retry recognises a committed append after a lost acknowledgement while another edit waits", async () => {
  const { library, store, records, persist, send } = await setup();
  store.save.mockImplementationOnce(async (save) => {
    persist(save);
    throw new Error("Lost reply");
  });
  library.beginImport("revision")!.confirm(preview("four"));
  await settle();
  send({ type: "layer/toggle", id: "notes" });
  await library.retry("a");
  await settle();
  expect(editionIds(records.get("a"))).toHaveLength(4);
  expect(records.get("a")?.page.layers[0]?.visible).toBe(false);
  expect(store.save.mock.calls[1]?.[0].base?.page.background).toBe(
    library.active?.state.page.background,
  );
  expect(store.save).toHaveBeenCalledTimes(2);
});

test("a revision choice flushes immediately and a pending preference coalesces to the last selection", async () => {
  const { send, store, places, library } = await setup();
  await settle();
  store.remember.mockClear();
  const slow = deferred<void>();
  store.remember.mockReturnValueOnce(slow.promise);
  send({ type: "view/revision", id: "one" });
  expect(store.remember).toHaveBeenCalledOnce();
  expect(store.remember.mock.calls[0]![3]).toMatchObject({ revisionId: "one" });
  send({ type: "view/revision", id: "three" });
  send({ type: "view/revision", id: "two" });
  expect(store.remember).toHaveBeenCalledOnce();
  slow.resolve();
  await settle();
  expect(store.remember).toHaveBeenCalledTimes(2);
  expect(places.get("a")).toMatchObject({ revisionId: "two" });
  expect(library.active?.state.revisionId).toBe("two");
  expect(store.save).not.toHaveBeenCalled();
});
