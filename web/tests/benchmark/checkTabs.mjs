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
  await context.close();

  const editors = await browser.newContext({ hasTouch: true });
  editors.setDefaultTimeout(5_000);
  const launch = await originHarness(editors, "../../src/main.tsx");
  const button = (tab, name) => tab.getByRole("button", { name, exact: true });
  const saved = (tab) => button(tab, "Save details, Saved locally").waitFor();
  const writer = await launch();
  await button(writer, "Add layer").click();
  await saved(writer);
  const second = await launch();
  await button(second, "Save details, Read-only").waitFor();
  assert.equal(await button(second, "Pen").count(), 0);
  await button(second, "Zoom in").click();
  await button(writer, "Hide Layer 2").click();
  await saved(writer);
  await button(second, "Edit a copy").click();
  await button(second, "Pages, Untitled page (copy)").waitFor();
  await saved(second);
  await button(second, "Show Layer 2").click();
  await saved(second);
  assert.equal(await button(writer, "Show Layer 2").count(), 1);
  await writer.close();
  await button(second, "Pages, Untitled page (copy)").tap();
  await second.getByRole("dialog").getByText("Untitled page", { exact: true }).tap();
  await button(second, "Show Layer 2").waitFor();
  await button(second, "Add layer").click();
  await saved(second);
  console.log(
    "Real editor tabs verified read-only navigation, latest-save copy, independent layers and takeover.",
  );
} finally {
  await browser.close();
}
