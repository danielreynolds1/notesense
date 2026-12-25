import assert from "node:assert/strict";
import { chromium } from "playwright";
import { originHarness } from "./origin.mjs";

const browser = await chromium.launch();
try {
  const context = await browser.newContext();
  const open = await originHarness(context, "tabs.ts");
  const tabs = await Promise.all([open(), open()]);
  const claims = await Promise.all(tabs.map((tab) => tab.evaluate(() => window.openNote("A"))));
  assert.equal(claims.filter((claim) => claim.editable).length, 1);
  const [owner, reader] = claims[0].editable ? tabs : tabs.toReversed();
  assert.equal(await owner.evaluate(() => window.editNote("A", "First")), 1);
  assert.deepEqual(await reader.evaluate(() => window.openNote("A")), {
    editable: false,
    title: "First",
  });
  assert.equal((await reader.evaluate(() => window.openNote("B"))).editable, true);
  assert.equal(await reader.evaluate(() => window.editNote("B", "Independent")), 1);
  assert.equal(await owner.evaluate(() => window.editNote("A", "Last")), 2);
  await owner.close();
  assert.deepEqual(await reader.evaluate(() => window.openNote("A")), {
    editable: true,
    title: "Last",
  });
  assert.equal(await reader.evaluate(() => window.editNote("A", "Third")), 3);
  await reader.evaluate(() => window.leaveNote("A"));
  const other = await open();
  assert.deepEqual(await other.evaluate(() => window.openNote("A")), {
    editable: true,
    title: "Third",
  });
  assert.equal(await reader.evaluate(() => window.editNote("B", "Separate")), 2);
  console.log(
    "Two same-origin tabs verified simultaneous claims, closure, reopening and independent writes.",
  );
} finally {
  await browser.close();
}
