import { expect, test, vi } from "vitest";
import { Client } from "../../src/sync/client";
import { deferred } from "../fixtures/library";
import { savedPages } from "./savedPages";

test("a delayed response and a new request both need the current account context", async () => {
  let allowed = true;
  const expired = vi.fn();
  const client = new Client(
    { owner: "a", epoch: "one", label: "user", context: "first", csrf: "token" },
    () => allowed,
    expired,
  );
  const waiting = deferred<Response>();
  const call = vi.spyOn(window, "fetch").mockImplementation(() => waiting.promise);
  try {
    const first = client.request("/search", { method: "POST", json: { query: "Dolphin" } });
    allowed = false;
    waiting.resolve(Response.json({ rows: [{ id: "must stay private" }] }));
    await expect(first).rejects.toMatchObject({ code: "sign_in" });
    await expect(client.request("/pages")).rejects.toMatchObject({ code: "sign_in" });
    expect(call).toHaveBeenCalledOnce();
    expect(expired).not.toHaveBeenCalled();
  } finally {
    call.mockRestore();
  }
});

test("switching waits for local publication and refuses to abandon a failed save", async () => {
  const { store, library } = await savedPages();
  await library.start();
  const block = deferred<never>();
  vi.spyOn(store, "save").mockImplementationOnce(() => block.promise);
  library.create("Important notes");
  const current = library.active!;
  const leaving = library.settle();
  await vi.waitFor(() => expect(store.save).toHaveBeenCalledOnce());
  block.reject(new DOMException("Disk full", "QuotaExceededError"));
  await expect(leaving).resolves.toBe(false);
  expect(current.dirty).toBe(true);
  expect(current.failure).toContain("full");
  await library.retry(current.id);
  await expect(library.settle()).resolves.toBe(true);
  expect((await store.read(current.id)).title).toBe("Important notes");
});
