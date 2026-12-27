import { test } from "node:test";
import assert from "node:assert/strict";
import {
  launch,
  button,
  canvas,
  analyses,
  listReady,
  openReport,
  rows,
  search,
  add,
  write,
  browse,
  row,
  rename,
  title,
  openPanel,
} from "./fixture.mjs";

test("the v2 editor ignores a retired profile and pending queue, and separates identical titles", async (t) => {
  const app = await launch(t);
  const { page } = await app.device();
  const paths = [];
  page.on("request", (r) => paths.push(new URL(r.url()).pathname));
  await page.evaluate(async () => {
    localStorage.setItem(
      "notesense.profile",
      JSON.stringify({
        access: { owner: "old", context: "s", epoch: "e", label: "Old reader" },
        selected: true,
      }),
    );
    localStorage.setItem("notesense.selectedLibrary", "old");
    await new Promise((resolve, reject) => {
      const request = indexedDB.open("notesense-account-old", 2);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("pending").add("Never publish", "old");
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
      request.onerror = reject;
    });
  });
  await page.reload();
  await title(page).waitFor();
  await rename(page, "Bearing vibration");
  await analyses(page);
  await app.login(page);
  assert.equal(await rows(page).count(), 0);
  await page.getByText("No analyses available").waitFor();
  assert(!paths.some((p) => p.startsWith("/api/v1") || p.endsWith("/commits")));
  assert.equal(await page.getByText(/Account|Old reader|Never publish/).count(), 0);
  await app.install();
  await button(page, "Refresh").click();
  await listReady(page);
  await row(page).waitFor();
  assert.equal(await rows(page).count(), 1);
  await openReport(page);
  assert.equal(await button(page, "Pan").getAttribute("aria-pressed"), "true");
  assert.equal(await button(page, "Pen").isDisabled(), true);
  assert.equal(await page.locator("[data-layer-id]").count(), 0);
  assert.equal(await button(page, /Rename page|Trash|Import|New page|Copy/).count(), 0);
  await add(page, "Only me");
  await write(page, "Bottlenosedolphins in the test report");
  await browse(page);
  assert.deepEqual(await search(page, "olph"), [
    ["vib", "note", null, "Bottlenosedolphins in the test report"],
  ]);
  await button(page, "This browser").click();
  await button(page, "Pages, Bearing vibration").waitFor();
  await canvas(page).waitFor();
  await openPanel(page);
  assert.equal(await page.locator('[aria-label="Recent pages"] li').count(), 1);
  const previous = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const request = indexedDB.open("notesense-account-old");
        request.onsuccess = () => {
          const read = request.result.transaction("pending").objectStore("pending").get("old");
          read.onsuccess = () => {
            request.result.close();
            resolve(read.result);
          };
        };
      }),
  );
  assert.equal(previous, "Never publish");
});
