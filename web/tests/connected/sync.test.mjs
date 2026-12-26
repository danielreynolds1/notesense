import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accept,
  button,
  current,
  dot,
  launch,
  openPanel,
  preview,
  readRows,
  select,
  signed,
  synced,
} from "./fixture.mjs";

test("download a listed worksheet on demand and reuse both editions when receiving a dot", async (t) => {
  const { device } = await launch(t);
  const first = await signed(device);
  const sent = [];
  first.page.on("request", (req) => {
    if (req.method() !== "GET") sent.push(req);
  });
  await preview(first.page);
  assert.equal(sent.length, 0);
  await accept(first.page);
  await synced(first.page);
  const initial = sent.splice(0);
  assert.equal(initial.filter((r) => r.url().includes("/uploads/")).length, 3);
  assert.equal(initial.filter((r) => r.url().includes("/pages/")).length, 1);
  await preview(first.page, true);
  assert.equal(sent.length, 0);
  await accept(first.page, true);
  await synced(first.page);
  assert.equal(sent.filter((r) => r.url().includes("/uploads/")).length, 3);
  sent.length = 0;
  const second = await signed(device);
  const received = [];
  second.page.on("request", (req) => received.push(req));
  await openPanel(second.page);
  const report = second.page
    .getByRole("list", { name: "Recent pages" })
    .getByText("Bearing vibration", { exact: true });
  await report.waitFor();
  assert.equal((await readRows(second.page, second.name, "images")).length, 0);
  assert.equal(received.filter((r) => r.url().includes("/objects/")).length, 0);
  await second.context.setOffline(true);
  await report.click();
  await second.page.getByText(/^Connect to download this page/).waitFor();
  assert.equal((await readRows(second.page, second.name, "catalogue")).length, 0);
  await second.context.setOffline(false);
  await second.page.getByText(/Alice.*Offline/).waitFor({ state: "hidden" });
  await current(second.page, "Bearing vibration");
  await synced(second.page);
  assert.equal(received.filter((r) => r.url().includes("/objects/")).length, 6);
  assert.equal((await readRows(second.page, second.name, "images")).length, 2);
  received.length = 0;
  await dot(first.page);
  await synced(first.page);
  assert.equal(sent.length, 1);
  assert.equal(sent[0].method(), "PATCH");
  const patch = sent[0].postDataJSON();
  assert.equal(patch.append, undefined);
  assert.equal(patch.layers[0].put.length, 1);
  await openPanel(second.page);
  await button(second.page, "Retry sync").click();
  // Downloads preserve the receiver's own camera. Fit the new margin note.
  await button(second.page, "Fit visible notes").click();
  await second.page.locator("[data-stroke-id]").first().waitFor({ state: "attached" });
  const transferred = received.filter((r) => r.method() === "POST" && r.url().endsWith("/items"));
  assert.equal(transferred.length, 1);
  assert.deepEqual(transferred[0].postDataJSON().items, [
    [patch.layers[0].id, patch.layers[0].put[0].id],
  ]);
  assert.equal(received.filter((r) => r.url().includes("/objects/")).length, 0);
  await second.context.setOffline(true);
  await second.page.reload();
  await button(second.page, "Pages, Bearing vibration").waitFor();
  await button(second.page, "Fit visible notes").click();
  assert.equal((await readRows(second.page, second.name, "images")).length, 2);
  await second.page.locator("[data-stroke-id]").first().waitFor({ state: "attached" });
});

test("a second tab can remove a clean download while an offline edition stays protected", async (t) => {
  const { device } = await launch(t);
  const { page, open, name, context } = await signed(device);
  await preview(page);
  await accept(page);
  await synced(page);
  await openPanel(page);
  await button(page, "New page").click();
  await synced(page);
  const peer = await open();
  await button(peer, /^Save details, Read-only/).waitFor();
  await select(peer, false);
  await context.setOffline(true);
  await preview(page, false, "tests/fixtures/bearing-vibration.md");
  await accept(page);
  await openPanel(peer);
  await peer.getByText("Offline storage", { exact: true }).click();
  await button(peer, "Remove downloads").click();
  await peer.getByText(/Removed 2 downloaded pages. Kept 1/).waitFor();
  assert.equal((await readRows(peer, name, "catalogue")).length, 1);
  assert.equal((await readRows(peer, name, "backgrounds")).length, 1);
  assert.equal((await readRows(peer, name, "pending")).length, 1);
  await page.reload();
  await button(page, "Pages, Bearing vibration review").waitFor();
});
