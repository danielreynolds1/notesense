import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import {
  isolated,
  snapshot,
  trustedCheckpoint,
  recover,
  tenant,
  testGroup,
} from "../../../server/dist/tests/service.js";
import {
  launch,
  api,
  button,
  openReport,
  add,
  write,
  browse,
  correction,
  search,
  rows,
} from "./fixture.mjs";

async function evidence(page) {
  const read = await api(page, "/pages/vib");
  const queries = {};
  for (const term of [
    "Bearing vibration",
    "sensor mount",
    "mount",
    "calibration",
    "Observation",
    "occurred at 60 s",
    "occurred at 120 s",
  ]) {
    queries[term] = await search(page, term);
  }
  return { read, queries };
}

test("recover an older snapshot through correction and grant withdrawal, then reopen via a new service", async (t) => {
  const app = await launch(t);
  const settings = { database: app.database, history: app.history, tenant };
  const backup = join(app.root, "snapshot");
  await app.install();
  const sam = await app.signed(),
    mei = await app.signed("Mei");
  await openReport(sam.page);
  await openReport(mei.page);
  await add(sam.page);
  await write(sam.page, "Observation shared by Sam", 0.35, 0.4);
  await add(sam.page, "Only me");
  await write(sam.page, "Check the sensor mount", 0.35, 0.6);
  const previous = await add(mei.page, "Only me");
  const snap = await snapshot(settings, backup);
  assert.equal(snap.resources, 3);
  await write(mei.page, "Calibration reminder", 0.35, 0.25);
  const latest = await app.publish(await correction());
  await app.grants([testGroup]);
  await browse(mei.page);
  const approved = await evidence(mei.page);
  assert.equal(approved.read.status, 200);
  assert.equal(approved.read.body.revisions.length, 2);
  assert.equal(approved.read.body.layers.length, 2);
  assert.deepEqual(approved.queries["sensor mount"], []);
  assert.deepEqual(approved.queries.mount, [
    ["vib", "report", latest.revision, "<span>Drive-end mount</span>"],
  ]);
  assert.deepEqual(approved.queries.calibration, [["vib", "note", null, "Calibration reminder"]]);
  assert.deepEqual(approved.queries.Observation, [
    ["vib", "note", null, "Observation shared by Sam"],
  ]);
  assert.deepEqual(approved.queries["occurred at 60 s"], []);
  assert.equal(approved.queries["occurred at 120 s"][0][2], latest.revision);
  assert.equal((await api(sam.page, "/pages/vib")).status, 404);
  const oldAddress = app.url;
  await sam.context.close();
  await mei.context.close();
  await app.stop();
  await assert.rejects(fetch(oldAddress + "/api/v2/health"));
  const trusted = await trustedCheckpoint(settings);
  const target = await isolated();
  t.after(target.drop);
  const restored = { ...settings, database: target.database };
  assert.deepEqual(await recover(restored, backup, trusted), {
    position: trusted.position,
    replayed: 3,
  });
  assert.equal(trusted.position, snap.position + 3);
  await app.start(undefined, { ...restored, readOnly: true });
  for (const name of ["Sam", "Jo", "Both", "Mei"]) {
    const { page, context } = await app.signed(name);
    const matches = await rows(page).count();
    const { read, queries } = await evidence(page);
    if (name === "Sam" || name === "Jo") {
      assert.equal(matches, 0);
      assert.deepEqual(read, { status: 404, body: { code: "missing" } });
      assert(Object.values(queries).every((q) => !q.length));
    } else {
      assert.equal(matches, 1);
      if (name === "Mei") {
        assert.deepEqual({ read, queries }, approved);
        assert.equal((await api(page, "/pages/vib/commits", previous)).status, 503);
      } else {
        assert.equal(read.body.layers.length, 1);
        assert.equal(read.body.layers[0].author.name, "Sam");
        assert.deepEqual(queries, { ...approved.queries, calibration: [] });
      }
      await openReport(page);
      const chooser = page.getByLabel("Background revision");
      assert.equal(await chooser.inputValue(), latest.revision);
      await chooser.selectOption(read.body.revisions[0].id);
      assert.match(
        await page.locator('[role="application"] canvas').getAttribute("aria-label"),
        /Sensor A/,
      );
      assert.equal(await page.locator("[data-text-id]").count(), name === "Mei" ? 2 : 1);
      assert.doesNotMatch(await page.locator("body").innerText(), /Check the sensor mount/);
      const legacy = await page.evaluate(async () => {
        const response = await fetch("/api/v1/pages/vib");
        return [response.status, await response.text()];
      });
      assert.equal(legacy[0], 404);
      assert.doesNotMatch(legacy[1], /Bearing|Calibration|Observation|VIB-17/);
    }
    await context.close();
  }
  await app.start(undefined, restored);
  const { page } = await app.signed("Mei");
  assert.deepEqual(await api(page, "/pages/vib/commits", previous), {
    status: 409,
    body: { code: "epoch" },
  });
  assert.deepEqual(await evidence(page), approved);
  await openReport(page);
  await add(page);
  await write(page, "New observation after recovery");
  await browse(page);
  assert.deepEqual(await search(page, "after recovery"), [
    ["vib", "note", null, "New observation after recovery"],
  ]);
  await button(page, "This browser").click();
  await button(page, /^Pages, /).waitFor();
});
