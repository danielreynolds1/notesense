import { test } from "node:test";
import assert from "node:assert/strict";
import {
  launch,
  signed,
  rename,
  synced,
  showTrash,
  removePage,
  trashList,
  recent,
  button,
  readRows,
  current,
  openPanel,
  refreshSync,
  reauthenticate,
} from "./fixture.mjs";

const day = 24 * 60 * 60 * 1000;
const deadline = (page) => trashList(page).getByText(/^Expires /);
test("cancel before submission, settle a lost delete and restore an uncached page from another device", async (t) => {
  const { device, advance } = await launch(t);
  const { page, context, name } = await signed(device);
  await rename(page, "Dolphin");
  await synced(page);
  const first = (await readRows(page, name, "heads"))[0];
  await context.setOffline(true);
  await removePage(page);
  await showTrash(page);
  await trashList(page).getByText("Removal pending").waitFor();
  assert.equal(await deadline(page).count(), 0);
  assert.equal(await recent(page).getByText("Dolphin").count(), 0);
  await button(page, "Cancel removal of Dolphin").click();
  await current(page, "Dolphin");
  assert.deepEqual(await readRows(page, name, "pending"), []);
  await removePage(page);
  await showTrash(page);
  advance(2 * day);
  const sent = Promise.withResolvers();
  const retry = Promise.withResolvers();
  const mutations = [];
  await page.route("**/api/v1/pages/*", async (route) => {
    const req = route.request();
    if (req.method() !== "DELETE") return route.continue();
    mutations.push(req.headers()["x-mutation"]);
    if (mutations.length > 1) return route.continue();
    const reply = await route.fetch();
    sent.resolve(await reply.json());
    await retry.promise;
    await route.abort().catch(() => {});
  });
  t.after(() => retry.resolve());
  await context.setOffline(false);
  const reply = await sent.promise;
  assert.equal(reply.expiresAt, first.editedAt + 32 * day);
  assert.equal(await button(page, "Cancel removal of Dolphin").count(), 0);
  assert.equal(await deadline(page).count(), 0);
  retry.resolve();
  await deadline(page).waitFor();
  assert.equal(mutations.length, 2);
  assert.equal(mutations[0], mutations[1]);
  const second = await signed(device);
  await showTrash(second.page);
  await deadline(second.page).waitFor();
  assert.equal(await deadline(second.page).innerText(), await deadline(page).innerText());
  assert.equal((await readRows(second.page, second.name, "catalogue")).length, 0);
  await second.context.setOffline(true);
  await button(second.page, "Restore Dolphin").click();
  await trashList(second.page).getByText("Restore pending").waitFor();
  assert.equal(await recent(second.page).getByText("Dolphin").count(), 0);
  await second.context.setOffline(false);
  await current(second.page, "Dolphin");
  await synced(second.page);
  await refreshSync(page);
  await current(page, "Dolphin");
  await synced(page);
  assert.equal((await readRows(page, name, "heads"))[0].generation, 3);
});

test("an offline removal against a newer publication needs fresh confirmation", async (t) => {
  const { device } = await launch(t);
  const laptop = await signed(device);
  await rename(laptop.page, "Earlier");
  await synced(laptop.page);
  const { page, context, name } = await signed(device);
  await openPanel(page);
  await current(page, "Earlier");
  await synced(page);
  await context.setOffline(true);
  await removePage(page);
  await rename(laptop.page, "Later changes");
  await synced(laptop.page);
  await context.setOffline(false);
  await openPanel(page);
  await button(page, "Review conflict for Earlier").click();
  await page.getByRole("dialog", { name: "Removal paused" }).waitFor();
  await button(page, "Dismiss removal").click();
  await current(page, "Later changes");
  await synced(page);
  assert.equal((await readRows(page, name, "heads"))[0].expiresAt, null);
  assert.deepEqual(await readRows(page, name, "pending"), []);
});

test("a queued restore submitted after 720 hours cannot revive the original ID", async (t) => {
  const { device, advance } = await launch(t);
  const { page, context, name } = await signed(device);
  await rename(page, "Expired");
  await synced(page);
  await removePage(page);
  await showTrash(page);
  await deadline(page).waitFor();
  await context.setOffline(true);
  await button(page, "Restore Expired").click();
  await trashList(page).getByText("Restore pending").waitFor();
  advance(30 * day);
  await context.setOffline(false);
  await reauthenticate(page);
  await openPanel(page);
  await page.getByText(/^Restore was not accepted/).waitFor();
  assert.deepEqual(await readRows(page, name, "pending"), []);
  assert.equal(await recent(page).getByText("Expired").count(), 0);
});

for (const state of ["trashed", "restored", "expired"])
  test(
    "a stale edit returning to a " + state + " original can only become a separate page",
    async (t) => {
      const { device, advance, app } = await launch(t);
      const laptop = await signed(device);
      await rename(laptop.page, "Original");
      await synced(laptop.page);
      const { page, context, name } = await signed(device);
      await openPanel(page);
      await current(page, "Original");
      await synced(page);
      const original = (await readRows(page, name, "catalogue"))[0].id;
      await context.setOffline(true);
      await rename(page, "Independent");
      await removePage(laptop.page);
      await showTrash(laptop.page);
      await deadline(laptop.page).waitFor();
      if (state === "restored") {
        await button(laptop.page, "Restore Original").click();
        await current(laptop.page, "Original");
        await synced(laptop.page);
      }
      if (state === "expired") {
        advance(30 * day);
        await app.restart();
      }
      await context.setOffline(false);
      if (state === "expired") await reauthenticate(page);
      await openPanel(page);
      await button(page, "Review conflict for Independent").click();
      await button(page, "Keep my work as a new page").click();
      await button(page, "Pages, Independent (copy)").waitFor();
      await synced(page);
      const heads = await readRows(page, name, "heads");
      const old = heads.find((row) => row.id === original);
      const copy = heads.find((row) => row.id !== original);
      assert.equal(heads.length, 2);
      assert.equal(copy.title, "Independent (copy)");
      assert.equal(copy.generation, 1);
      if (state === "expired") assert.equal(old.retired, true);
      else {
        assert.equal(old.title, "Original");
        assert.equal(old.expiresAt === null, state === "restored");
        assert.equal(old.generation, state === "restored" ? 3 : 2);
      }
      assert.equal((await readRows(page, name, "pending")).length, 0);
    },
  );

test("a clean second device follows remote removal, restoration and expiry", async (t) => {
  const { device, advance, app } = await launch(t);
  const laptop = await signed(device);
  await rename(laptop.page, "Shared");
  await synced(laptop.page);
  const { page, name } = await signed(device);
  await openPanel(page);
  await current(page, "Shared");
  await synced(page);
  await removePage(laptop.page);
  await showTrash(laptop.page);
  await deadline(laptop.page).waitFor();
  await refreshSync(page);
  await button(page, "Pages, Untitled page").waitFor();
  await showTrash(page);
  await deadline(page).waitFor();
  assert.equal((await readRows(page, name, "catalogue"))[0].deletedAt > 0, true);
  await button(page, "Dismiss").click();
  await button(laptop.page, "Restore Shared").click();
  await current(laptop.page, "Shared");
  await synced(laptop.page);
  await refreshSync(page);
  await current(page, "Shared");
  await synced(page);
  await removePage(laptop.page);
  await showTrash(laptop.page);
  await deadline(laptop.page).waitFor();
  advance(30 * day);
  await app.restart();
  await openPanel(page);
  await button(page, "Retry sync").click();
  await reauthenticate(page);
  await button(page, "Pages, Untitled page").waitFor();
  assert.deepEqual(await readRows(page, name, "catalogue"), []);
  assert.deepEqual(await readRows(page, name, "pins"), []);
});
