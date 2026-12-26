import assert from "node:assert/strict";
import { test } from "node:test";
import {
  accept,
  button,
  copy,
  launch,
  openPanel,
  preview,
  readRows,
  rename,
  select,
  session,
  signIn,
} from "./fixture.mjs";

test("choose a saved two-edition worksheet, cancel, copy, then explicitly handle a collision", async (t) => {
  const { device } = await launch(t);
  const { open } = await device({ viewport: { width: 320, height: 700 }, hasTouch: true });
  const page = await open();
  await preview(page);
  await accept(page);
  await preview(page, true);
  await accept(page, true);
  const source = (await readRows(page, "notesense", "catalogue"))[0];
  await signIn(page);
  const name = "notesense-account-" + (await session(page)).owner;
  await button(page, "Copy to account").tap();
  const dialog = page.getByRole("dialog", { name: /Copy .* to account/ });
  await dialog.getByText(/Original files can contain material omitted/).waitFor();
  assert.match(await dialog.innerText(), /Alice/);
  assert(await button(dialog, "Cancel").evaluate((button) => button === document.activeElement));
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.deepEqual(await readRows(page, name, "catalogue"), []);
  await copy(page);
  const list = await readRows(page, name, "catalogue");
  assert.equal(list.length, 1);
  assert.equal(list[0].id, source.id);
  const editions = (rows) =>
    rows.map((row) => [row.edition.id, row.ordinal, row.edition.source.name, row.images]);
  assert.deepEqual(
    editions(await readRows(page, name, "backgrounds")),
    editions(await readRows(page, "notesense", "backgrounds")),
  );
  assert.equal((await readRows(page, name, "images")).length, 2);
  await rename(page, "Edited independently");
  await select(page, false);
  await button(page, "Pages, " + source.title).waitFor();
  await openPanel(page);
  await copy(page, true);
  const both = await readRows(page, name, "catalogue");
  assert.equal(both.length, 2);
  assert.equal(both.find((row) => row.id === source.id).title, "Edited independently");
  assert.equal(both.find((row) => row.id !== source.id).title, source.title);
  assert.deepEqual(await readRows(page, "notesense", "catalogue"), [source]);
  assert.equal((await readRows(page, name, "images")).length, 4);
});

test("account preview and cancellation never send document bytes or searchable words", async (t) => {
  const { device } = await launch(t);
  const { open, context } = await device();
  const page = await open();
  await signIn(page);
  await select(page);
  const name = "notesense-account-" + (await session(page)).owner;
  const traffic = [];
  page.on("request", (request) => {
    if (request.method() !== "GET") traffic.push([request.url(), request.postDataBuffer()?.length]);
  });
  await preview(page);
  const dialog = page.getByRole("dialog", { name: "Import document" });
  assert.match(await dialog.innerText(), /Alice/);
  await dialog.getByText(/Original files can contain material omitted/).waitFor();
  await button(dialog, "Cancel").click();
  await button(page, "Close pages").click();
  assert.deepEqual(traffic, []);
  assert.deepEqual(await readRows(page, name, "backgrounds"), []);
  await context.setOffline(true);
  await preview(page);
  await accept(page);
  await preview(page, true);
  const append = page.getByRole("dialog", { name: "Import background revision" });
  assert.match(await append.innerText(), /Alice/);
  await button(append, "Cancel").click();
  await button(page, "Close pages").click();
  assert.equal((await readRows(page, name, "backgrounds")).length, 1);
  await preview(page, true);
  await accept(page, true);
  await page.reload();
  await button(page, "Pages, Bearing vibration").waitFor();
  assert.equal((await readRows(page, name, "backgrounds")).length, 2);
  assert.equal((await readRows(page, name, "pending")).length, 1);
  assert.deepEqual(traffic, []);
});
