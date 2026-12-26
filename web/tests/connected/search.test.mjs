import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accept,
  button,
  launch,
  openPanel,
  preview,
  query,
  readRows,
  rename,
  recent,
  saved,
  select,
  signed,
  signIn,
  current,
  synced,
  textNote,
} from "./fixture.mjs";

const file = (name, text) => ({
  name,
  mimeType: name.endsWith(".md") ? "text/markdown" : "text/html",
  buffer: Buffer.from(text),
});
const first = file(
  "first.html",
  "<h1>Sea life</h1><table><tr><td>Dol<b>phin</b> habitat</td></tr></table>",
);
const second = file(
  "second.md",
  "# Mammals\n\nA [dol*phin*](https://example.invalid/target) swims.\n\n`<img src=bad>`",
);
const last = file("last.md", "# Cetaceans\n\nWhale");
const chooser = (page) => page.getByRole("combobox", { name: "Background revision" });

test("Dolphin and olph find a title, repeated typed text and the latest worksheet online, known titles only offline and in This browser", async (t) => {
  const { device } = await launch(t);
  const { page, context, name } = await signed(device);
  const requests = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/api/v1/search")) requests.push(r.postDataJSON().query);
  });
  await rename(page, "Dolphins");
  await synced(page);
  await openPanel(page);
  await button(page, "New page").click();
  await saved(page);
  await rename(page, "Wildlife");
  await synced(page);
  await textNote(page, "Bottlenosedolphin. Dolphin. Dolphins.");
  await synced(page);
  await preview(page, false, first);
  await accept(page);
  await synced(page);
  const entries = await readRows(page, name, "catalogue");
  const byName = (title) => entries.find((row) => row.title === title).id;
  const expected = [
    [byName("Dolphins"), "title"],
    [byName("Wildlife"), "note"],
    [byName("Sea life"), "worksheet"],
  ].sort(([a], [b]) => (a < b ? -1 : 1));
  for (const word of ["Dolphin", " oLpH "]) assert.deepEqual(await query(page, word), expected);
  assert.equal(await recent(page).locator("li").count(), 3);
  assert.match(await recent(page).innerText(), /Bottlenosedolphin/);
  await context.setOffline(true);
  await page.getByText(/Content search unavailable/).waitFor();
  for (const word of ["Dolphin", "olph"])
    assert.deepEqual(await query(page, word, false), [[byName("Dolphins"), "title"]]);
  await select(page, false);
  await rename(page, "Dolphins");
  await openPanel(page);
  await button(page, "New page").click();
  await saved(page);
  await rename(page, "Wildlife");
  await textNote(page, "Bottlenosedolphin. Dolphin.");
  await preview(page, false, first);
  await accept(page);
  for (const offline of [true, false]) {
    if (!offline) await context.setOffline(false);
    for (const word of ["Dolphin", "olph"]) {
      const matches = await query(page, word, false);
      assert.equal(matches.length, 1);
      assert.notEqual(matches[0][0], byName("Dolphins"));
      assert.equal(matches[0][1], "title");
    }
  }
  assert.deepEqual(requests, ["Dolphin", "oLpH"]);
});

test("a touch selection opens the matching edition at 320px, Escape preserves the chosen view", async (t) => {
  const { device } = await launch(t);
  const { page, name } = await signed(() =>
    device({ viewport: { width: 320, height: 660 }, hasTouch: true }),
  );
  await preview(page, false, first);
  await accept(page);
  await synced(page);
  await preview(page, true, second);
  await accept(page, true);
  await synced(page);
  const id = (await readRows(page, name, "catalogue"))[0].id;
  await chooser(page).selectOption({ index: 0 });
  const one = await chooser(page).inputValue();
  assert.deepEqual(await query(page, "habitat"), []);
  assert.deepEqual(await query(page, "olph"), [[id, "worksheet"]]);
  const dialog = page.getByRole("dialog", { name: "Pages" });
  assert.equal(await dialog.evaluate((el) => el.scrollWidth <= el.clientWidth), true);
  assert.match(await recent(page).innerText(), /A dolphin swims/);
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await chooser(page).inputValue(), one);
  await query(page, "<img");
  assert.match(await recent(page).innerText(), /<img src=bad>/);
  assert.equal(await recent(page).locator("img").count(), 0);
  await recent(page).getByText("Sea life", { exact: true }).tap();
  await dialog.waitFor({ state: "hidden" });
  assert.notEqual(await chooser(page).inputValue(), one);
  await preview(page, true, last);
  await accept(page, true);
  await synced(page);
  assert.deepEqual(await query(page, "Dolphin"), []);
  assert.deepEqual(await query(page, "Whale"), [[id, "worksheet"]]);
  await page.getByRole("searchbox").press("Enter");
  await dialog.waitFor({ state: "hidden" });
  assert.equal(await chooser(page).evaluate((select) => select.selectedIndex), 2);
});

test("rapid typing, disconnection mid-query and Retry never turn a service error into a miss", async (t) => {
  const { device } = await launch(t);
  const { page, context } = await signed(device);
  await rename(page, "Sea");
  await synced(page);
  await textNote(page, "Dolphin");
  await synced(page);
  const start = Promise.withResolvers(),
    release = Promise.withResolvers();
  t.after(() => release.resolve());
  const calls = [];
  await page.route("**/api/v1/search", async (route) => {
    calls.push(route.request().postDataJSON().query);
    if (calls.length === 1) {
      const response = await route.fetch();
      start.resolve();
      await release.promise;
      await route.fulfill({ response }).catch(() => {});
    } else if (calls.length === 2) await route.abort();
    else await route.continue();
  });
  await openPanel(page);
  await page.keyboard.type("Dolphin");
  await start.promise;
  await context.setOffline(true);
  await page.getByText("No matching titles on this device").waitFor();
  release.resolve();
  assert.deepEqual(calls, ["Dolphin"]);
  await context.setOffline(false);
  await button(page, "Retry search").waitFor();
  assert.equal(await recent(page).locator("li").count(), 0);
  await button(page, "Retry search").click();
  await recent(page).getByText("Sea", { exact: true }).waitFor();
  assert.deepEqual(calls, ["Dolphin", "Dolphin", "Dolphin"]);
});

test("switching owner from a second tab prevents a delayed search from appearing", async (t) => {
  const { app, device } = await launch(t);
  const { page, open } = await signed(device);
  await rename(page, "Alice private Dolphin");
  await synced(page);
  const other = await open();
  await openPanel(other);
  const started = Promise.withResolvers(),
    release = Promise.withResolvers(),
    done = Promise.withResolvers();
  t.after(() => release.resolve());
  await page.route("**/api/v1/search", async (route) => {
    const result = await route.fetch();
    started.resolve();
    await release.promise;
    await route.fulfill({ response: result }).catch(() => {});
    done.resolve();
  });
  await openPanel(page);
  await page.getByRole("searchbox").fill("Dolphin");
  await started.promise;
  await button(other, "Sign out").click();
  await button(page, "Pages, Untitled page").waitFor();
  app.config.subject = "Bob";
  await signIn(other);
  await select(other);
  release.resolve();
  await done.promise;
  for (const tab of [other, page]) {
    await openPanel(tab);
    await tab.getByText(/Account · Bob/).waitFor();
    assert.doesNotMatch(await tab.locator("body").innerText(), /Alice private/);
  }
  assert.deepEqual(await query(other, "Dolphin"), []);
});

test("choosing an obsolete worksheet hit rechecks the version and refreshes without opening a different edition", async (t) => {
  const { device } = await launch(t);
  const laptop = await signed(device);
  await preview(laptop.page, false, first);
  await accept(laptop.page);
  await synced(laptop.page);
  const { page } = await signed(device);
  const hits = await query(page, "Dolphin");
  assert.equal(hits.length, 1);
  await preview(laptop.page, true, last);
  await accept(laptop.page, true);
  await synced(laptop.page);
  await recent(page).getByText("Sea life", { exact: true }).click();
  await page.getByText("No matching pages", { exact: true }).waitFor();
  await button(page, "Pages, Untitled page").waitFor();
  assert.deepEqual(await query(page, "Whale"), hits);
  await current(page, "Sea life");
  assert.equal(await chooser(page).evaluate((select) => select.selectedIndex), 1);
});
