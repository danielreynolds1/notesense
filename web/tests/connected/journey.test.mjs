import assert from "node:assert/strict";
import { test } from "node:test";
import { bundle } from "../benchmark/origin.mjs";
import {
  accept,
  button,
  copy,
  current,
  dot,
  launch,
  openPanel,
  preview,
  readRows,
  refreshSync,
  rename,
  session,
  signIn,
  signed,
  synced,
  textNote,
  removePage,
  showTrash,
  trashList,
} from "./fixture.mjs";
import { lookup } from "./published.mjs";

// Import and approve both illustrated editions in the real editor. Populate
// only the starting ink through the existing independent storage fixture.
async function prepare(device, url) {
  const { context, open } = await device();
  context.setDefaultTimeout(15000);
  const local = await open();
  await preview(local);
  await accept(local);
  await preview(local, true);
  await accept(local, true);
  const { id } = (await readRows(local, "notesense", "catalogue"))[0];
  await local.close();
  const fixture = await context.newPage();
  await fixture.route("**/fixture", (r) =>
    r.fulfill({ contentType: "text/html", body: "<!doctype html><title>Fixture</title>" }),
  );
  await fixture.goto(url + "/fixture");
  const { script } = await bundle("fixtures.ts");
  await fixture.addScriptTag({ content: script.code });
  await fixture.evaluate((id) => window.seedNotes(id), id);
  const counts = await fixture.evaluate((id) => window.counts(id), id);
  assert.equal(counts.items, 3025);
  assert.equal(counts.images, 2);
  await fixture.close();
  const page = await open();
  await button(page, "Pages, Bearing vibration").waitFor();
  await signIn(page);
  const account = await session(page);
  assert.deepEqual(await lookup(page, "occurred at 120 s"), []);
  await copy(page);
  await synced(page);
  return { page, context, id, open, name: "notesense-account-" + account.owner };
}

async function checkDot(laptop, tablet) {
  const writes = [];
  const track = (req) => {
    if (["PUT", "PATCH", "POST", "DELETE"].includes(req.method())) writes.push(req);
  };
  laptop.page.on("request", track);
  await dot(laptop.page);
  await synced(laptop.page);
  laptop.page.off("request", track);
  assert.equal(writes.length, 1);
  const request = writes[0];
  assert.equal(request.method(), "PATCH");
  const patch = request.postDataJSON(),
    layer = patch.layers[0],
    item = layer.put[0];
  assert.equal(item.kind, "stroke");
  assert.equal(item.points.length, 1);
  assert.deepEqual(patch, {
    formatVersion: 2,
    layers: [
      {
        id: layer.id,
        put: [item],
        insert: [[layer.id === "notes" ? 3000 : 25, item.id]],
      },
    ],
  });
  const received = [];
  tablet.page.on("response", (res) => {
    if (/\/(items|objects\/|uploads\/)/.test(res.url())) received.push(res);
  });
  const applied = tablet.page.waitForResponse((r) => r.url().endsWith("/items"));
  await refreshSync(tablet.page);
  const response = await applied;
  assert.deepEqual(response.request().postDataJSON().items, [[layer.id, item.id]]);
  assert.deepEqual(await response.json(), [[layer.id, item]]);
  assert.equal(received.length, 1);
  await tablet.page.getByRole("searchbox").waitFor({ state: "hidden" });
  await synced(tablet.page);
  const locations = [];
  for (const device of [laptop, tablet]) {
    await button(device.page, "Fit visible notes").click();
    const path = device.page.locator('[data-stroke-id="' + item.id + '"]');
    await path.waitFor({ state: "attached" });
    const box = await path.boundingBox();
    assert.ok(box);
    locations.push(box);
  }
  for (const key of ["x", "y", "width", "height"])
    assert.ok(Math.abs(locations[0][key] - locations[1][key]) < 1);
  return {
    sent: request.postDataBuffer().length,
    received: (await response.body()).length,
    id: item.id,
  };
}

test("a two-device illustrated worksheet stays editable and searchable through conflict, deletion and expiry", async (t) => {
  const { app, device, advance } = await launch(t);
  const laptop = await prepare(device, app.url);
  const { id, page } = laptop;
  const tablet = await signed(device);
  tablet.context.setDefaultTimeout(15000);
  const lesson = [[id, "worksheet"]];
  assert.deepEqual(await lookup(page, "occurred at 120 s"), lesson);
  assert.deepEqual(await lookup(page, "occurred at 60 s"), []);
  assert.deepEqual(await lookup(page, "Dolphin"), []);
  await openPanel(tablet.page);
  await current(tablet.page, "Bearing vibration");
  await synced(tablet.page);
  const transfer = await checkDot(laptop, tablet);
  t.diagnostic(
    "One dot on 3,025 strokes. PATCH " +
      transfer.sent +
      " bytes. Item response " +
      transfer.received +
      " bytes.",
  );
  assert.deepEqual(await lookup(tablet.page, "occurred at 120 s"), lesson);
  await offlineJourney(t, app, device, advance, laptop, tablet, transfer.id);
});

async function offlineJourney(t, app, device, advance, laptop, tablet, dotId) {
  const { id } = laptop;
  const { page, context, name } = tablet;
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await textNote(page, "Dolphin anatomy");
  await page.reload();
  await button(page, "Pages, Bearing vibration").waitFor();
  await page.locator("[data-text-id]").filter({ hasText: "Dolphin anatomy" }).waitFor();
  assert.equal((await readRows(page, name, "images")).length, 2);
  assert.equal((await readRows(page, name, "pending")).length, 1);
  assert.deepEqual(await lookup(laptop.page, "olph"), []);

  const stored = Promise.withResolvers(),
    release = Promise.withResolvers();
  t.after(() => release.resolve());
  const sent = [];
  await page.route("**/api/v1/pages/*", async (route) => {
    const req = route.request();
    if (req.method() !== "PATCH") return route.continue();
    sent.push([req.headers()["x-mutation"], req.postData()]);
    if (sent.length !== 1) return route.continue();
    const reply = await route.fetch();
    stored.resolve(reply.status());
    await release.promise;
    await route.abort().catch(() => {});
  });
  await context.setOffline(false);
  assert.equal(await stored.promise, 200);
  await context.setOffline(true);
  release.resolve();
  assert.deepEqual(await lookup(laptop.page, "olph"), [[id, "note"]]);
  await rename(page, "Tablet version");
  await refreshSync(laptop.page);
  await laptop.page.getByRole("searchbox").waitFor({ state: "hidden" });
  await synced(laptop.page);
  await rename(laptop.page, "Laptop version");
  await synced(laptop.page);
  assert.deepEqual(await lookup(laptop.page, "Laptop version"), [[id, "title"]]);
  assert.deepEqual(await lookup(laptop.page, "Tablet version"), []);
  await context.setOffline(false);
  await button(page, /^Save details, Saved locally, Review conflict/).waitFor();
  assert.deepEqual(sent[1], sent[0]);
  assert.equal(sent.length, 3);
  assert.notEqual(sent[2][0], sent[0][0]);
  await openPanel(page);
  await button(page, "Review conflict for Tablet version").click();
  await button(page, "Keep my work as a new page").click();
  await button(page, "Pages, Tablet version (copy)").waitFor();
  await synced(page);
  const copyId = (await readRows(page, name, "catalogue")).find((row) => row.id !== id).id;
  assert.deepEqual(
    await lookup(page, "Dolphin"),
    [copyId, id].sort().map((key) => [key, "note"]),
  );
  assert.deepEqual(await lookup(page, "Tablet version"), [[copyId, "title"]]);
  assert.equal((await readRows(page, name, "images")).length, 4);
  assert.equal((await readRows(page, name, "backgrounds")).length, 4);
  await button(page, "Fit visible notes").click();
  await page.locator('[data-stroke-id="' + dotId + '"]').waitFor({ state: "attached" });
  await page.locator("[data-text-id]").filter({ hasText: "Dolphin anatomy" }).waitFor();

  app.config.subject = "Bob";
  const other = await signed(device);
  for (const query of ["Dolphin", "occurred at 120 s", "Laptop version"])
    assert.deepEqual(await lookup(other.page, query), []);
  await other.context.close();
  app.config.subject = "Alice";
  await removePage(laptop.page);
  await showTrash(laptop.page);
  await trashList(laptop.page)
    .getByText(/^Expires /)
    .waitFor();
  assert.deepEqual(await lookup(page, "olph"), [[copyId, "note"]]);
  assert.deepEqual(await lookup(page, "occurred at 120 s"), [[copyId, "worksheet"]]);
  advance(720 * 3600000);
  await app.restart();
  const after = await signed(device);
  after.context.setDefaultTimeout(15000);
  assert.deepEqual(await lookup(after.page, "Laptop version"), []);
  assert.deepEqual(await lookup(after.page, "Dolphin"), [[copyId, "note"]]);
  await openPanel(after.page);
  await current(after.page, "Tablet version (copy)");
  await synced(after.page);
  await button(after.page, "Fit visible notes").click();
  await after.page.locator('[data-stroke-id="' + dotId + '"]').waitFor({ state: "attached" });
  await after.page.locator("[data-text-id]").filter({ hasText: "Dolphin anatomy" }).waitFor();
  await rename(after.page, "Edited after expiry");
  await synced(after.page);
  assert.deepEqual(await lookup(after.page, "Edited after expiry"), [[copyId, "title"]]);
}
