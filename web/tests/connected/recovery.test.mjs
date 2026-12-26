import assert from "node:assert/strict";
import { test } from "node:test";
import { execFileSync } from "node:child_process";
import { join, resolve } from "node:path";
import {
  accept,
  button,
  current,
  launch,
  openPanel,
  preview,
  reauthenticate,
  readRows,
  rename,
  removePage,
  saved,
  session,
  signed,
  synced,
  showTrash,
  textNote,
  trashList,
} from "./fixture.mjs";
import { lookup } from "./published.mjs";

const admin = (...args) =>
  execFileSync(process.execPath, [resolve("../server/dist/src/admin.js"), ...args], {
    encoding: "utf8",
  });
async function add(page, title) {
  await openPanel(page);
  await button(page, "New page").click();
  await saved(page);
  await rename(page, title);
  await synced(page);
}

test("restore a live backup, keep newer offline and acknowledged device work, then reopen writes", async (t) => {
  const { device, root, app, data } = await launch(t);
  const { page, context, name } = await signed(device);
  context.setDefaultTimeout(15000);
  const old = await session(page);
  await preview(page);
  await accept(page);
  await synced(page);
  await textNote(page, "Dolphin");
  await synced(page);
  await add(page, "Reef");
  await add(page, "Remove afterwards");
  const originals = await readRows(page, name, "catalogue");
  const id = (title) => originals.find((r) => r.title === title).id;
  const snapshot = join(root, "backup"),
    recovered = join(root, "recovered");
  assert.match(admin("backup", data, snapshot), /objects: 3/);
  await removePage(page);
  await showTrash(page);
  await trashList(page)
    .getByText(/^Expires /)
    .waitFor();
  await current(page, "Reef");
  await rename(page, "Reef updated after backup");
  await synced(page);
  await openPanel(page);
  await current(page, "Bearing vibration");
  await synced(page);
  await context.setOffline(true);
  await rename(page, "Offline lesson");
  await page.reload();
  await button(page, "Pages, Offline lesson").waitFor();
  assert.equal((await readRows(page, name, "pending")).length, 1);

  await app.restart(data, true);
  assert.match(admin("restore", snapshot, join(data, "history"), recovered), /objects: 3/);
  await app.restart(recovered, true);
  const check = await signed(device);
  const access = await session(check.page);
  assert.equal(access.owner, old.owner);
  assert.notEqual(access.epoch, old.epoch);
  assert.deepEqual(await lookup(check.page, "Dolphin"), [[id("Bearing vibration"), "note"]]);
  assert.deepEqual(await lookup(check.page, "Reef"), [[id("Reef"), "title"]]);
  for (const query of ["Remove afterwards", "updated after backup", "Offline lesson"])
    assert.deepEqual(await lookup(check.page, query), []);
  await showTrash(check.page);
  await trashList(check.page).getByText("Remove afterwards").waitFor();

  const writes = [];
  page.on("request", (req) => {
    if (["PUT", "PATCH", "DELETE"].includes(req.method())) writes.push(req);
  });
  await context.setOffline(false);
  await reauthenticate(page);
  await openPanel(page);
  const review = (label) => button(page, "Review conflict for " + label);
  await review("Offline lesson").waitFor();
  await review("Reef updated after backup").waitFor();
  assert.equal(writes.length, 0);
  assert.equal((await readRows(page, name, "conflicts")).length, 2);
  await review("Offline lesson").click();
  await page.getByText(/account was recovered from a backup/).waitFor();
  const blocked = page.waitForResponse((r) => r.status() === 503 && r.request().method() === "PUT");
  await button(page, "Keep my work as a new page").click();
  await blocked;
  await button(page, /^Save details, Saved locally, Sync failed/).waitFor();
  const queued = await readRows(page, name, "pending");
  assert.equal(queued.length, 1);
  const copy = queued[0].id;
  assert.notEqual(copy, id("Bearing vibration"));
  assert.deepEqual(await lookup(check.page, "Offline lesson"), []);

  await app.restart(recovered);
  await openPanel(page);
  await button(page, "Retry sync").click();
  await synced(page);
  assert.deepEqual(await lookup(check.page, "Offline lesson"), [[copy, "title"]]);
  assert.deepEqual(
    await lookup(check.page, "Dolphin"),
    [copy, id("Bearing vibration")].sort().map((id) => [id, "note"]),
  );
  await review("Reef updated after backup").click();
  const created = page.waitForResponse(
    (r) => r.status() === 200 && r.request().method() === "PUT" && r.url().includes("/pages/"),
  );
  await button(page, "Keep my work as a new page").click();
  const receipt = await (await created).json();
  assert.notEqual(receipt.id, id("Reef"));
  assert.deepEqual(await lookup(check.page, "updated after backup"), [[receipt.id, "title"]]);
  assert.deepEqual(await readRows(page, name, "conflicts"), []);
  assert.ok(writes.every((r) => !originals.some((row) => r.url().endsWith("/pages/" + row.id))));
  await button(page, "Close pages").click();
  await button(page, "Pages, Offline lesson (copy)").waitFor();
  assert.equal((await readRows(page, name, "images")).length, 2);
});
