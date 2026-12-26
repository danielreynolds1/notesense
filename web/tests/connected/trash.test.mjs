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
