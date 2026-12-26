import { expect, onTestFinished, test, vi } from "vitest";
import { Library } from "../../src/library/library";
import {
  createPage,
  appendStroke,
  appendRevision,
  eraseStrokes,
  type Page,
} from "../../src/model/page";
import { openAccount, transact } from "../../src/storage/database";
import type { Snapshot } from "../../src/storage/pages";
import { newId } from "../../src/ui/newId";
import { queueLifecycle } from "../../src/sync/queue";
import { acknowledge, freeze, sources } from "../../src/sync/flight";
import { illustrated } from "../fixtures/documentPage";
import { sketch } from "../fixtures/sketches";
import { accountFixture, base, keys, queue, submit } from "./accountFixture";

async function fixture() {
  const account = await accountFixture();
  const { store } = account;
  const { owner } = await store.claim("p");
  onTestFinished(() => owner?.release().catch(() => {}));
  const initial = createPage("p", "notes", illustrated());
  const save = (
    before: Snapshot | null,
    page: Page = before?.page ?? initial,
    token = owner!.token,
  ) => {
    const seq = (before?.revision ?? 0) + 1;
    return store.save({
      page,
      title: "Lecture " + seq,
      base: before,
      token,
      editedAt: seq,
      writeId: "s" + seq,
    });
  };
  const first = await save(null),
    second = await save(first);
  return { ...account, save, first, second, release: () => owner!.release() };
}

function breakPending(mode: string) {
  const put = IDBObjectStore.prototype.put;
  return vi.spyOn(IDBObjectStore.prototype, "put").mockImplementation(function (
    this: IDBObjectStore,
    value: unknown,
    key?: IDBValidKey,
  ) {
    if (this.name === "pending") {
      if (mode === "quota") throw new DOMException("Disk full", "QuotaExceededError");
      this.transaction.abort();
      throw new DOMException("Interrupted", "AbortError");
    }
    return put.call(this, value, key);
  });
}

for (const mode of ["quota", "abort", "writer"])
  for (const kind of ["stroke", "edition", "recovery"]) {
    test(
      mode + " failure preserves both account saves and pending " + kind + " work for retry",
      async () => {
        const { db, store, save, first, second } = await fixture();
        const page =
          kind === "stroke"
            ? appendStroke(second.page, "notes", sketch)
            : kind === "edition"
              ? appendRevision(second.page, illustrated("next"))
              : { ...first.page, background: second.page.background };
        const original = await queue(db);
        const before = await keys(db, "pins");
        const fault = mode === "writer" ? null : breakPending(mode);
        try {
          await expect(
            save(second, page, mode === "writer" ? "stale" : undefined),
          ).rejects.toBeTruthy();
        } finally {
          fault?.mockRestore();
        }
        expect(await queue(db)).toEqual(original);
        expect(await keys(db, "pins")).toEqual(before);
        expect(await keys(db, "backgrounds")).toHaveLength(1);
        expect(await keys(db, "images")).toHaveLength(1);
        expect((await store.read("p")).entry).toEqual(second.entry);
        expect((await store.read("p", "previous")).page).toEqual(first.page);
        expect((await save(second, page)).entry.writeId).toBe("s3");
        expect((await queue(db))?.operations.map((op) => op.mutation)).toEqual(["s3"]);
      },
    );
  }
test("the editor retries a failed previous-save restore through the same durable path", async () => {
  const { db, store, owner, second, release } = await fixture();
  await release();
  const library = new Library(async () => store, newId, Date.now, owner);
  onTestFinished(() => library.close());
  await library.start();
  const active = library.active!;
  const fault = breakPending("quota");
  try {
    await library.restorePrevious(library.activation, active.base!);
  } finally {
    fault.mockRestore();
  }
  expect(library.notice).toContain("full");
  expect(active.base!.entry).toEqual(second.entry);
  await library.restorePrevious(library.activation, active.base!);
  expect(active.title).toBe("Lecture 1");
  expect((await queue(db))?.operations[0]?.revision).toBe(3);
});

test("save 8 survives a lost reply and restart, save 10 keeps its own change and only safe pins retire", async () => {
  const { db, store, save, owner, second, release } = await fixture();
  let current = second;
  for (let rev = 3; rev <= 7; rev++) current = await save(current);
  const seven = await submit(db, 7);
  expect(seven.flight.request.patch?.append?.map((edition) => edition.id)).toEqual(["one"]);
  const eighth = await save(current, appendStroke(current.page, "notes", sketch));
  const { flight, result } = await submit(db, 8, "p", false);
  expect(flight.request.command.base).toBe("server7");
  expect(flight.request.patch?.append).toBeUndefined();
  expect(flight.request.patch?.layers[0]?.put).toHaveLength(1);
  const ninth = await save(eighth, eraseStrokes(eighth.page, "notes", new Set([sketch.id])));
  const tenth = await save(ninth);
  expect((await queue(db))?.operations.map((op) => op.mutation)).toEqual(["s8", "s10"]);
  expect(await keys(db, "items")).toHaveLength(0);
  expect(await keys(db, "pins")).toContainEqual(["p", "item", "notes", sketch.id, 8]);
  expect((await store.read("p")).entry).toEqual(tenth.entry);
  await release();
  db.close();
  const next = await openAccount(owner);
  try {
    const replay = await freeze(next, "p", newId);
    expect(replay).toEqual({ ...flight, submitted: true });
    expect(await acknowledge(next, result)).toBe(true);
    expect((await base(next))?.revision).toBe(8);
    expect(await acknowledge(next, result)).toBe(false);
    expect(await keys(next, "pins")).toContainEqual(["p", "item", "notes", sketch.id, 8]);
    const successor = await submit(next, 10);
    expect(successor.flight.request.command.base).toBe("server8");
    expect(successor.flight.request.patch?.layers[0]?.remove).toEqual([sketch.id]);
    expect(await queue(next)).toBeUndefined();
    expect((await base(next))?.revision).toBe(10);
    expect(await keys(next, "pins")).toEqual([["p", "base"]]);
  } finally {
    next.close();
  }
});
test("a staged edition is immutable and removal and restore separate content batches", async () => {
  const { db, save, second } = await fixture();
  const first = await freeze(db, "p", newId);
  const initial = await sources(db, first!);
  expect(initial.map((file) => file.upload.kind)).toEqual(["source", "layout", "image"]);
  const third = await save(second, appendRevision(second.page, illustrated("later")));
  await transact(db, ["pending", "heads", "pins", "sync"], "readwrite", async (table) => {
    await queueLifecycle(table, third.entry, "trash", "delete");
    await queueLifecycle(table, third.entry, "restore", "undo");
  });
  await save(third);
  expect((await queue(db))?.operations.map((op) => op.mutation)).toEqual([
    "s2",
    "s3",
    "delete",
    "undo",
    "s4",
  ]);
  expect(await sources(db, first!)).toEqual(initial);
  for (const [index, action] of ["create", "update", "trash", "restore", "update"].entries()) {
    const { flight } = await submit(db, index + 1);
    expect(flight.request.command.action).toBe(action);
    expect(flight.request.command.base).toBe(index ? "server" + index : null);
    if (index === 1) expect(flight.request.patch?.append?.map((e) => e.id)).toEqual(["later"]);
  }
  expect(await queue(db)).toBeUndefined();
});

test("only finished editor changes enqueue work, including Undo, Redo and independent copies", async () => {
  const { db, store, owner, save, second, release } = await fixture();
  await save(second, appendRevision(second.page, illustrated("r2")));
  await submit(db, 3);
  await release();
  const library = new Library(async () => store, newId, Date.now, owner);
  onTestFinished(() => library.close());
  await library.start();
  const session = library.active!;
  session.dispatch({ type: "view/revision", id: "one" });
  session.dispatch({ type: "view/zoom", direction: "in" });
  session.dispatch({ type: "tool/select", tool: "pen" });
  const start = {
    type: "ink/start",
    id: "stroke",
    layerId: "notes",
    tool: "pen",
    touch: false,
  } as const;
  session.dispatch(start);
  expect(session.state.activeEdit?.kind).toBe("ink");
  session.dispatch({ type: "ink/cancel", id: "stroke" });
  session.dispatch({ type: "tool/select", tool: "text" });
  session.dispatch({ type: "text/start", id: "draft", layerId: "notes", at: { x: 0, y: 0 } });
  expect(session.state.text?.id).toBe("draft");
  expect(await queue(db)).toBeUndefined();
  session.dispatch({ type: "text/finish", id: "draft", box: null });
  expect(await queue(db)).toBeUndefined();
  session.dispatch({ type: "tool/select", tool: "pen" });
  session.dispatch(start);
  session.dispatch({ type: "ink/draw", id: "stroke", points: sketch.points });
  await library.settle();
  const drawn = await submit(db, 4, "p", false);
  expect(drawn.flight.request.patch?.layers[0]?.put?.[0]?.id).toBe("stroke");
  expect(drawn.flight.request.patch?.append).toBeUndefined();
  session.dispatch({ type: "history/replay", direction: "undo" });
  await library.settle();
  expect(session.state.history.redo).toHaveLength(1);
  expect(await acknowledge(db, drawn.result)).toBe(true);
  const undone = await submit(db, 5);
  expect(undone.flight.request.patch?.layers[0]?.remove).toEqual(["stroke"]);
  expect(session.state.history.redo).toHaveLength(1);
  session.dispatch({ type: "history/replay", direction: "redo" });
  await library.settle();
  expect((await submit(db, 6)).flight.request.patch?.layers[0]?.put).toHaveLength(1);
  session.rename("Renamed");
  await library.settle();
  expect((await submit(db, 7)).flight.request.patch).toEqual({
    title: "Renamed",
    formatVersion: 2,
    layers: [],
  });
  await library.copy("p", library.activation);
  await library.settle();
  const copy = library.active!;
  expect(copy.id).not.toBe("p");
  expect(copy.state.history.undo).toHaveLength(0);
  expect((await freeze(db, copy.id, newId))?.request.patch?.append).toHaveLength(2);
});
