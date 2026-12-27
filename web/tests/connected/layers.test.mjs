import test from "node:test";
import assert from "node:assert/strict";
import { dynamics, testGroup } from "../../../server/dist/tests/service.js";
import {
  launch,
  add,
  api,
  button,
  canvas,
  committed,
  openReport,
  refresh,
  rows,
  stroke,
  write,
  search,
  browse,
} from "./fixture.mjs";
const layer = (page, id) => page.locator('[data-layer-id="' + id + '"]');
const command = async (page, id, name) => {
  await layer(page, id)
    .getByRole("button", { name: /^Actions for/ })
    .click();
  await page.getByRole("menuitem", { name, exact: true }).click();
};
const destination = (page) => page.getByRole("status", { name: "Writing destination" });
const rename = async (page, id, name) => {
  await command(page, id, "Rename");
  await page.getByLabel("Layer name").fill(name);
  await committed(page, () => page.keyboard.press("Enter"));
};
const authorLayers = async (page) => (await api(page, "/pages/vib")).body.layers;
const ids = async (page) => (await authorLayers(page)).map((l) => l.id);

test("Sam, Mei, a dual member and Jo see only current grants, including direct requests and an already open tab", async (t) => {
  const app = await launch(t);
  await app.install();
  const { convert } = await import("./fixture.mjs");
  await app.publish(
    await convert("thermal.md", "# Temperature\n\nThermal scan"),
    "THM-04",
    "therm",
    "Thermal survey",
  );
  await app.grants([testGroup], "THM-04");
  const sam = (await app.signed()).page,
    mei = (await app.signed("Mei")).page;
  const both = (await app.signed("Both")).page,
    jo = (await app.signed("Jo")).page;
  for (const [reader, expected] of [
    [sam, ["vib"]],
    [mei, ["therm", "vib"]],
    [both, ["therm", "vib"]],
    [jo, []],
  ])
    assert.deepEqual(
      await rows(reader).evaluateAll((nodes) => nodes.map((el) => el.dataset.pageId)),
      expected,
    );
  assert.equal((await api(sam, "/pages/therm")).status, 404);
  await openReport(mei, "therm");
  await browse(mei);
  await openReport(sam);
  await openReport(mei);
  await openReport(both);
  const view = (await api(sam, "/pages/vib")).body;
  const first = view.revisions[0];
  assert.equal(first.images.length, 2);
  for (const reader of [sam, mei, both]) {
    const description = await reader
      .locator('[role="application"] canvas')
      .getAttribute("aria-label");
    assert.match(description, /peak vibration/);
    assert.match(description, /RMS/);
    assert.match(description, /Sensor A/);
  }
  assert.deepEqual(await search(jo, "bearing"), []);
  const create = await add(sam),
    id = create.edits[0].id;
  await committed(sam, () => stroke(sam));
  for (const path of [
    "/pages/vib",
    "/pages/vib/layers/" + id,
    "/pages/vib/revisions/" + first.id,
    "/pages/vib/revisions/" + first.id + "/resources/" + first.images[0].id,
  ]) {
    const result = await api(jo, path);
    assert.deepEqual(result, { status: 404, body: { code: "missing" } });
  }
  assert.equal((await api(jo, "/pages/vib/commits", create)).status, 404);
  await app.grants([dynamics]);
  await refresh(both);
  assert.equal((await api(both, "/pages/vib")).status, 200);
  assert.equal((await api(mei, "/pages/vib")).status, 404);
  await app.grants([]);
  assert.equal((await api(both, "/pages/vib")).status, 404);
  assert.equal((await api(sam, "/pages/vib/commits", create)).status, 404);
  await button(both, "Refresh report").click();
  await button(both, "Return to analyses").waitFor();
  assert.equal(await canvas(both).count(), 0);
  assert.doesNotMatch(await both.locator("body").innerText(), /Bearing|VIB-17|Sam|Both/);
  assert.equal(await both.evaluate(() => document.activeElement.textContent), "Return to analyses");
});

test("at 320px the audience and author remain visible on keyboard and touch while the panel is closed", async (t) => {
  const app = await launch(t);
  await app.install();
  const { page } = await app.signed("Sam", {
    viewport: { width: 320, height: 700 },
    hasTouch: true,
  });
  await openReport(page);
  assert.match(await destination(page).innerText(), /Choose/);
  for (const name of ["Pen", "Select", "Text", "Eraser", "Highlighter"])
    assert(await button(page, name).isDisabled());
  const addPrivate = button(page, "Add Only me layer");
  await addPrivate.focus();
  await committed(page, () => page.keyboard.press("Enter"));
  await button(page, "Close layers").press("Space");
  assert.equal(await page.getByRole("complementary", { name: "Layers" }).count(), 0);
  assert.match(await destination(page).innerText(), /Sam · Only me · Layer 1/);
  assert(await canvas(page).evaluate((el) => el === document.activeElement));
  await button(page, "Open layers").tap();
  await committed(page, () => button(page, "Add Shared layer").tap());
  assert.match(await destination(page).innerText(), /Sam · Shared · Layer 2/);
  await button(page, "Close layers").tap();
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 320);
  for (const control of [
    button(page, "Open layers"),
    destination(page),
    button(page, "Text"),
    canvas(page),
  ]) {
    const box = await control.boundingBox();
    assert(
      box.x >= 0 && box.x + box.width <= 320 && box.height > 0 && box.y + box.height <= 700,
      JSON.stringify(box),
    );
  }
});

test("layer names belong to their author, visibility and locks stay personal, and deletion never switches audience", async (t) => {
  const app = await launch(t);
  await app.install();
  const sam = (await app.signed()).page,
    mei = (await app.signed("Mei")).page;
  await openReport(sam);
  await openReport(mei);
  const shared = (await add(sam)).edits[0].id;
  await rename(sam, shared, "Results");
  await committed(sam, () => stroke(sam));
  const privateId = (await add(sam, "Only me")).edits[0].id;
  await rename(sam, privateId, "Findings");
  await write(sam, "Check the sensor mount");
  await layer(sam, shared)
    .getByRole("button", { name: /^Results · Sam, Shared/ })
    .press("Enter");
  await button(sam, "Close layers").press("Space");
  assert.match(await destination(sam).innerText(), /Sam · Shared · Results/);
  assert(await canvas(sam).evaluate((el) => el === document.activeElement));
  await button(sam, "Open layers").press("Enter");
  await layer(sam, privateId)
    .getByRole("button", { name: /^Findings · Sam, Only me/ })
    .press("Space");
  await refresh(mei);
  const other = layer(mei, shared);
  assert.equal(await mei.locator("[data-layer-id]").count(), 1);
  assert.match(await other.innerText(), /Sam, Shared, Read-only/);
  assert(await other.getByRole("button", { name: /^Results/ }).isDisabled());
  assert(!(await mei.locator("body").innerText()).includes("Findings"));
  assert.equal((await api(mei, "/pages/vib/layers/" + privateId)).status, 404);
  const samLayer = (await authorLayers(sam)).find((l) => l.id === privateId);
  const meiView = (await api(mei, "/pages/vib")).body;
  const probe = await api(mei, "/pages/vib/items", {
    version: meiView.version,
    items: [[privateId, samLayer.items[0][0]]],
  });
  assert.deepEqual(probe, { status: 404, body: { code: "missing" } });
  await other.getByRole("button", { name: /^Actions for/ }).click();
  for (const name of ["Rename", "Delete"])
    assert(await mei.getByRole("menuitem", { name }).isDisabled());
  await mei.keyboard.press("Escape");
  const own = (await add(mei)).edits[0].id;
  await rename(mei, own, "Findings");
  await rename(mei, own, "Results");
  assert.match(await layer(mei, own).innerText(), /Mei, Shared/);
  await command(mei, shared, "Move up");
  assert.equal(await mei.locator("[data-layer-id]").first().getAttribute("data-layer-id"), shared);
  await other.getByRole("button", { name: /^Hide / }).click();
  assert.equal(await mei.locator("[data-stroke-id]").count(), 0);
  assert.equal(await sam.locator("[data-stroke-id]").count(), 1);
  await command(mei, shared, "Lock");
  assert.match(await other.innerText(), /Shared, Read-only, Hidden, Locked/);
  await other.getByRole("button", { name: /^Show / }).click();
  assert.equal(await mei.locator("[data-stroke-id]").count(), 1);
  const original = (await authorLayers(sam)).find((l) => l.id === shared);
  await button(mei, "Eraser").click();
  await mei.locator("[data-stroke-id]").first().click({ force: true });
  await canvas(mei).focus();
  await mei.keyboard.press("Delete");
  await committed(mei, () => stroke(mei));
  assert.deepEqual(
    (await authorLayers(mei)).find((l) => l.id === shared),
    original,
  );
  await refresh(sam);
  assert.equal(await sam.locator("[data-stroke-id]").count(), 2);
  assert.match(await destination(sam).innerText(), /Only me · Findings/);
  await command(sam, privateId, "Lock");
  assert.match(await destination(sam).innerText(), /Locked/);
  assert(await button(sam, "Text").isDisabled());
  assert.equal(await button(sam, "Undo").getAttribute("aria-disabled"), "true");
  await canvas(sam).focus();
  await sam.keyboard.press("Control+z");
  assert.equal((await authorLayers(sam)).find((l) => l.id === privateId).items.length, 1);
  await command(sam, privateId, "Unlock");
  await layer(sam, privateId)
    .getByRole("button", { name: /^Hide / })
    .click();
  assert.match(await destination(sam).innerText(), /Hidden/);
  await browse(sam);
  assert.equal((await search(sam, "sensor mount")).length, 1);
  await openReport(sam);
  assert.match(await destination(sam).innerText(), /Hidden/);
  await layer(sam, privateId)
    .getByRole("button", { name: /^Show / })
    .click();
  await command(sam, privateId, "Delete");
  await button(sam, "Cancel").click();
  assert((await ids(sam)).includes(privateId));
  await command(sam, privateId, "Delete");
  await committed(sam, () => button(sam, "Delete layer").click());
  assert.match(await destination(sam).innerText(), /Choose/);
  assert(!(await ids(sam)).includes(privateId));
  await committed(mei, () => stroke(mei, 0.6, 0.7));
  await refresh(sam);
  await committed(sam, () => button(sam, "Undo").click());
  assert.equal((await authorLayers(sam)).find((l) => l.id === privateId).audience, "private");
  await refresh(mei);
  assert(!(await ids(mei)).includes(privateId));
  assert.equal(await mei.locator("[data-stroke-id]").count(), 3);
  await browse(mei);
  assert.deepEqual(await search(mei, "Check the sensor mount"), []);
});
