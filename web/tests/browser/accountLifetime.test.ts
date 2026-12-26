import { expect, onTestFinished, test, vi } from "vitest";
import { transact, request } from "../../src/storage/database";
import { newId } from "../../src/ui/newId";
import { applyLifecycle } from "../../src/sync/retention";
import { Client } from "../../src/sync/client";
import { reviewRecovery } from "../../src/sync/recovery";
import { freeze, markSubmitted } from "../../src/sync/flight";
import { cancelRemoval } from "../../src/sync/lifecycle";
import { recoveryMs, type Change } from "../../src/sync/protocol";
import { documentPage } from "../fixtures/documentPage";
import { accountFixture, base, keys, queue, submit } from "./accountFixture";

async function setup() {
  const { db, store, owner } = await accountFixture();
  const rights = (await store.claim("p")).owner!;
  onTestFinished(() => rights.release().catch(() => {}));
  const save = {
    page: documentPage("p"),
    title: "Class",
    base: null,
    writeId: "first",
    token: rights.token,
    editedAt: 1,
  };
  const one = await store.save(save);
  const two = await store.save({ ...save, base: one, writeId: "second", editedAt: 2 });
  await submit(db, 1);
  const receipt = (await base(db))!;
  const head = {
    ...receipt.head,
    version: "removed",
    generation: 2,
    sequence: 2,
    expiresAt: recoveryMs + 100,
  };
  const signal = async (next: Change) =>
    transact(db, ["heads"], "readwrite", async (t) => {
      t("heads").put(next, "p");
    });
  const apply = (entry = two.entry, now = 101, expected: Change = head) =>
    applyLifecycle(
      db,
      entry,
      expected,
      rights.token,
      () => true,
      () => now,
    );
  return { db, owner, store, two, receipt, signal, apply, head, rights };
}

test("server deadline purges both local saves, editions, images, pins and preferences for that generation only", async () => {
  const { db, store, signal, apply, head, two, rights } = await setup();
  await store.remember("p", rights.token, two.entry.generation, "last");
  await signal(head);
  expect(await apply()).toBe(true);
  const row = (await store.lookup("p"))!;
  expect(row.deletedAt).toBe(100);
  expect(await apply(row, head.expiresAt - 1)).toBe(false);
  expect(await keys(db, "revisions")).toHaveLength(2);
  expect(await keys(db, "images")).toHaveLength(1);
  expect(await apply(row, head.expiresAt)).toBe(true);
  for (const name of [
    "revisions",
    "items",
    "backgrounds",
    "images",
    "catalogue",
    "pins",
    "preferences",
  ])
    expect(await keys(db, name)).toEqual([]);
  expect(await keys(db, "heads")).toEqual(["p"]);
});

test("a delayed cleanup cannot erase a restored generation or independent work", async () => {
  const { db, store, signal, apply, head, two, rights } = await setup();
  await signal(head);
  await apply();
  const removed = (await store.lookup("p"))!;
  const restored = { ...head, version: "restored", sequence: 3, generation: 3, expiresAt: null };
  await signal(restored);
  expect(await apply(removed, head.expiresAt)).toBe(false);
  expect(await apply(removed, head.expiresAt, restored)).toBe(true);
  const active = await store.read("p");
  expect(active.page).toEqual(two.page);
  const changed = await store.save({
    ...active,
    base: active,
    title: "Unsent",
    editedAt: 4,
    token: rights.token,
    writeId: "third",
  });
  const expired = { id: "p", retired: true, generation: 4, sequence: 5 } as const;
  await signal(expired);
  expect(await apply(changed.entry, head.expiresAt, expired)).toBe(false);
  expect((await store.read("p")).title).toBe("Unsent");
  expect(await queue(db)).toBeDefined();
});

test("cancelling a frozen but unsent delete fences the sender and preserves a preceding save", async () => {
  const { db, store, rights, two } = await setup();
  await store.trash(two.entry, rights.token, "remove");
  await rights.release();
  const flight = (await freeze(db, "p", newId))!;
  const { command } = flight.request;
  await cancelRemoval(db, "p", command.mutation, () => true);
  await expect(markSubmitted(db, command)).rejects.toBeTruthy();
  const active = await store.read("p");
  const next = (await store.claim("p")).owner!;
  const pending = await store.save({
    ...active,
    base: active,
    token: next.token,
    editedAt: 3,
    writeId: "unsent",
  });
  await store.trash(pending.entry, next.token, "remove");
  await next.release();
  const tail = (await queue(db))!.operations.at(-1)!;
  await cancelRemoval(db, "p", tail.mutation, () => true);
  expect((await queue(db))?.operations.map((o) => o.mutation)).toEqual(["unsent"]);
});

for (const same of [true, false])
  test(
    "a changed epoch " +
      (same
        ? "adopts identical immutable references"
        : "protects an acknowledged device version absent from a backup"),
    async () => {
      const { db, owner, receipt, signal } = await setup();
      const client = new Client(
        { owner, label: "A", epoch: "new", context: "ctx", csrf: "token" },
        () => true,
        vi.fn(),
      );
      const head = { ...receipt.head, version: "recovered" };
      await signal(head);
      await transact(db, ["sync"], "readwrite", async (t) => {
        t("sync").put("new", "epoch");
        t("sync").put("new", "reviewEpoch");
      });
      const manifest = structuredClone(receipt.remote);
      if (!same) Object.assign(manifest.page.layers[0]!.items, { 0: ["labelA", "historic"] });
      const fetch = vi
        .spyOn(window, "fetch")
        .mockRejectedValueOnce(new Error("disconnected"))
        .mockResolvedValue(Response.json({ head, manifest, items: [] }));
      onTestFinished(() => fetch.mockRestore());
      const review = () => reviewRecovery(db, client, async () => {}, newId);
      await expect(review()).rejects.toThrow();
      expect((await base(db))?.epoch).toBe("epoch");
      expect(await review()).toEqual(["p"]);
      expect(await review()).toEqual([]);
      expect((await base(db))?.head.version).toBe(same ? "recovered" : "server1");
      const conflicts = await request(
        db.transaction("conflicts").objectStore("conflicts").getAll(),
      );
      if (same) expect(conflicts).toEqual([]);
      else expect(conflicts[0]).toMatchObject({ id: "p", reason: "epoch", epoch: "new" });
      expect(await queue(db)).toBeUndefined();
    },
  );
