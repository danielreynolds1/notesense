import { test } from "node:test";
import assert from "node:assert/strict";
import { button, launch, openPanel, rename, saved, select, signIn, synced } from "./fixture.mjs";

test("a failed background operation and a later local save stay distinct on a narrow touch display", async (t) => {
  const { device } = await launch(t);
  const { open, context } = await device({ viewport: { width: 320, height: 700 }, hasTouch: true });
  const page = await open();
  await signIn(page);
  await select(page);
  await rename(page, "Lesson");
  await synced(page);
  const attempts = [];
  let fail = true;
  await context.route("**/api/v1/pages/*", async (route) => {
    if (fail && route.request().method() === "PATCH") {
      attempts.push(Date.now());
      await route.fulfill({ status: 503, json: { code: "busy" } });
    } else await route.continue();
  });
  await rename(page, "Unsent");
  await button(page, /Saved locally, Sync failed/).waitFor();
  await page.waitForRequest((req) => req.method() === "PATCH");
  assert(attempts.length >= 1);
  await openPanel(page);
  await button(page, "New page").tap();
  await saved(page);
  const details = button(page, /Saved locally, Synced · Other sync failed/);
  await details.waitFor();
  assert.equal(await page.locator("body").evaluate((body) => body.scrollWidth <= innerWidth), true);
  assert(attempts[1] - attempts[0] >= 850);
  await details.tap();
  const region = page.getByRole("region", { name: "Account sync" });
  await region.getByText(/Unsent · Could not sync/).waitFor();
  assert.equal(await region.locator("output").getAttribute("aria-live"), "polite");
  const retry = button(page, "Retry sync for Unsent");
  await retry.focus();
  assert(await retry.evaluate((target) => document.activeElement === target));
  assert(
    await page.getByRole("dialog").evaluate((target) => target.scrollWidth === target.clientWidth),
  );
  fail = false;
  await page.keyboard.press("Enter");
  await retry.waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  await synced(page);
  await context.setOffline(true);
  await rename(page, "Still saved");
  await button(page, /Saved locally, Offline · Pending/).waitFor();
  await context.setOffline(false);
  await synced(page);
});
