import { expect, test, vi, onTestFinished } from "vitest";
import { documentPage } from "../fixtures/documentPage";
import { accountFixture, base, keys, queue, submit } from "./accountFixture";
import { newId } from "../../src/ui/newId";
import { transact } from "../../src/storage/database";
import { otherKey, protect } from "../../src/sync/protect";
import { resolveConflict } from "../../src/sync/resolve";
import { createPage } from "../../src/model/page";

async function fixture() {
  const { db, store } = await accountFixture();
  const { owner } = await store.claim("p");
  const sibling = await store.claim("q");
  onTestFinished(() => owner!.release().catch(() => {}));
  const page = documentPage("p");
  if (page.background.kind !== "document") throw new Error("Missing fixture");
  const save = {
    token: owner!.token,
    editedAt: 1,
    base: null,
    writeId: "device1",
    page: createPage("p", "notes", page.background.revisions[0]),
    title: "Remote",
  };
  const first = await store.save(save);
  await submit(db, 1);
  const remote = (await base(db))!;
  const local = await store.save({
    ...save,
    base: first,
    writeId: "device2",
    title: "Local",
    page,
  });
  const other = await store.save({
    ...save,
    token: sibling.owner!.token,
    writeId: "q1",
    title: "Sibling",
    page: documentPage("q"),
  });
  await sibling.owner!.release();
  const pending = await protect(db, "p", "edit", "epoch", "fresh", async () => {});
  const server = { ...remote.head, sequence: 2, version: "other" };
  const conflict = { ...pending, ready: true, server };
  await transact(db, ["heads", "conflicts", "pins"], "readwrite", async (table) => {
    table("heads").put(server, "p");
    table("conflicts").put(conflict, "p");
    table("pins").put(
      { head: server, manifest: remote.remote, named: { page: first.page, title: first.title } },
      otherKey("p"),
    );
  });
  const resolve = (keep = true, allowed = () => true) =>
    resolveConflict(db, { conflict, entry: local.entry, keep }, owner!.token, newId, allowed);
  return { db, resolve, store, other, local, token: owner!.token };
}
test("failed copy rolls back both pages, and retry keeps exactly one complete editable copy", async () => {
  const { db, resolve, store, local, other } = await fixture();
  const before = await queue(db);
  const put = IDBObjectStore.prototype.add;
  const fault = vi.spyOn(IDBObjectStore.prototype, "add").mockImplementation(function (
    this: IDBObjectStore,
    value: unknown,
    key?: IDBValidKey,
  ) {
    if (this.name === "catalogue" && key === "p")
      throw new DOMException("Disk full", "QuotaExceededError");
    return put.call(this, value, key);
  });
  try {
    await expect(resolve()).rejects.toBeTruthy();
  } finally {
    fault.mockRestore();
  }
  expect(await queue(db)).toEqual(before);
  expect((await store.read("p")).page).toEqual(local.page);
  expect(await keys(db, "catalogue")).toEqual(["p", "q"]);
  expect(await keys(db, "conflicts")).toEqual(["p"]);
  expect(await resolve()).toBe("fresh");
  await expect(resolve()).rejects.toBeTruthy();
  const fresh = await store.read("fresh");
  expect(fresh.page).toEqual({ ...local.page, id: "fresh" });
  expect(fresh.entry).toMatchObject({ previous: null, current: 1, title: "Local (copy)" });
  expect((await store.read("p")).title).toBe("Remote");
  expect((await base(db))?.head.version).toBe("other");
  expect(await keys(db, "conflicts")).toEqual([]);
  expect(await queue(db)).toBeUndefined();
  expect((await queue(db, "fresh"))?.base).toBeNull();
  expect((await store.read("q")).page).toEqual(other.page);
  expect(await keys(db, "catalogue")).toEqual(["fresh", "p", "q"]);
  const { owner } = await store.claim("fresh");
  await store.save({
    ...fresh,
    base: fresh,
    token: owner!.token,
    editedAt: 3,
    writeId: "after",
    title: "Editable",
  });
  await owner!.release();
});
test("a superseded local save or cancelled visit cannot be discarded or copied", async () => {
  const { store, db, local, resolve, token } = await fixture();
  let calls = 0;
  await expect(resolve(false, () => ++calls === 1)).rejects.toBeTruthy();
  const newer = await store.save({
    ...local,
    base: local,
    token,
    title: "Later work",
    editedAt: 3,
    writeId: "later",
  });
  for (const keep of [true, false]) await expect(resolve(keep)).rejects.toBeTruthy();
  expect(await keys(db, "conflicts")).toEqual(["p"]);
  expect((await store.read("p")).entry).toEqual(newer.entry);
  expect(await keys(db, "catalogue")).toEqual(["p", "q"]);
});
