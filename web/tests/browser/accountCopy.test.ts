import { expect, onTestFinished, test, vi } from "vitest";
import { copySaved } from "../../src/library/copy";
import { Library } from "../../src/library/library";
import { Client } from "../../src/sync/client";
import { newId } from "../../src/ui/newId";
import { savedPages } from "./savedPages";
import { accountFixture, keys, submit } from "./accountFixture";
import { deferred } from "../fixtures/library";
import { removeDownloads } from "../../src/sync/cache";
import { openAccount } from "../../src/storage/database";
import { createPage } from "../../src/model/page";
import { illustrated } from "../fixtures/documentPage";

for (const change of ["source", "account"])
  test("reject a copy after the " + change + " changed", async () => {
    const { library: browser, seed } = await savedPages();
    await seed("p", ["Original"]);
    await browser.start();
    const { db, store, owner } = await accountFixture();
    const account = new Library(async () => store, newId, Date.now, owner);
    onTestFinished(() => account.close());
    const client = new Client(
      { owner, context: "selected", label: "A", epoch: "one", csrf: "test" },
      () => true,
      vi.fn(),
    );
    const delay = deferred<{ available: boolean }>();
    vi.spyOn(client, "request").mockReturnValue(delay.promise);
    let selected = true;
    const save = browser.active!.base!;
    const copy = copySaved(
      browser,
      account,
      client,
      { visit: browser.activation, source: save, context: "selected" },
      false,
      () => selected,
    );
    if (change === "source") {
      browser.rename(browser.activation, "Changed");
      await browser.settle();
    } else selected = false;
    delay.resolve({ available: true });
    expect(await copy).toBe("changed");
    expect(await keys(db, "pending")).toEqual([]);
    expect(await keys(db, "catalogue")).toEqual([]);
  });

test("download removal respects other writers, local-only editions, the listing and conflicts", async () => {
  const { db, store, owner } = await accountFixture();
  for (const id of ["clean", "editing", "pending", "conflict"]) {
    const { owner: lease } = await store.claim(id);
    await store.save({
      base: null,
      page: createPage(id, "n", illustrated()),
      title: id,
      token: lease!.token,
      writeId: newId(),
      editedAt: 1,
    });
    if (id !== "pending") await submit(db, 1, id);
    if (id !== "editing") await lease!.release();
    else onTestFinished(() => lease!.release().catch(() => {}));
  }
  db.transaction("conflicts", "readwrite")
    .objectStore("conflicts")
    .put({ id: "conflict" }, "conflict");
  const another = await openAccount(owner);
  try {
    const outcome = await removeDownloads(another, () => true, newId);
    expect(outcome).toEqual({ removed: ["clean"], kept: 3 });
    expect(await keys(db, "heads")).toContain("clean");
    expect(await keys(db, "catalogue")).toEqual(["conflict", "editing", "pending"]);
    expect(await keys(db, "backgrounds")).toEqual([
      ["conflict", "one"],
      ["editing", "one"],
      ["pending", "one"],
    ]);
    expect((await store.read("pending")).page.background.kind).toBe("document");
  } finally {
    another.close();
  }
});
