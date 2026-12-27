import { test } from "node:test";
import assert from "node:assert/strict";
import {
  launch,
  saved,
  correction,
  refresh,
  convert,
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

async function browserRecords(page) {
  return page.evaluate(async () => {
    const request = (operation) =>
      new Promise((resolve, reject) => {
        operation.onsuccess = () => resolve(operation.result);
        operation.onerror = () => reject(operation.error);
      });
    const db = await request(indexedDB.open("notesense"));
    try {
      const tx = db.transaction([...db.objectStoreNames]);
      const stores = await Promise.all(
        [...db.objectStoreNames].map(async (key) => {
          const store = tx.objectStore(key);
          return [key, await request(store.getAll())];
        }),
      );
      const data = Object.fromEntries(stores);
      const cacheKeys = await Promise.all(
        (await caches.keys()).map(async (name) =>
          (await (await caches.open(name)).keys()).map((req) => req.url),
        ),
      );
      const json = JSON.stringify([data, localStorage, sessionStorage, cacheKeys]);
      const content = JSON.stringify([
        data.catalogue,
        data.items,
        data.backgrounds,
        data.images,
        data.revisions,
      ]);
      const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(content));
      return {
        json,
        content: Array.from(new Uint8Array(digest)),
        cacheKeys: cacheKeys.flat(),
        names: (await indexedDB.databases()).map((r) => r.name),
      };
    } finally {
      db.close();
    }
  });
}

test("local document bytes and access survive sign-in, sign-out, disconnected startup and Trash", async (t) => {
  const app = await launch(t);
  await app.publish(
    await convert("private.html", "<p>Unpublished marker chalcedony</p>"),
    "VIB-17",
    "vib",
    "Secret bearings",
  );
  await app.grants();
  const { page, context } = await app.device();
  await openPanel(page);
  await button(page, "Import document").click();
  await page.getByLabel("Document file").setInputFiles("tests/fixtures/bearing-vibration.html");
  await page.getByRole("region", { name: "Document preview" }).waitFor();
  await button(page, "Create page").click();
  await saved(page);
  await rename(page, "My local medical chart");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  const initial = await browserRecords(page);
  await analyses(page);
  await app.login(page);
  await openReport(page);
  await add(page);
  await write(page, "Cobalt confidential");
  await browse(page);
  await search(page, "Cobalt");
  const session = await page.evaluate(
    async () => (await (await fetch("/api/v2/session")).json()).session,
  );
  const during = await browserRecords(page);
  assert.deepEqual(during.content, initial.content);
  assert.deepEqual(during.names, ["notesense"]);
  for (const term of [
    "Cobalt",
    "chalcedony",
    "Secret bearings",
    "Sam",
    session.csrf,
    session.context,
    session.author.id,
  ])
    assert(!during.json.includes(term), term.slice(0, 8));
  assert(during.cacheKeys.length > 1 && during.cacheKeys.every((url) => !url.includes("/api/")));
  assert.equal(page.url(), app.url + "/");
  await button(page, "Sign out").click();
  await button(page, "Sign in").waitFor();
  await button(page, "This browser").click();
  await button(page, "Pages, My local medical chart").waitFor();
  assert.deepEqual((await browserRecords(page)).content, initial.content);
  const requests = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/")) requests.push(r.url());
  });
  await context.setOffline(true);
  await page.reload();
  await button(page, "Pages, My local medical chart").waitFor();
  await openPanel(page);
  await page.getByRole("searchbox").fill("medical");
  assert.equal(await page.locator("[data-page-id]").count(), 1);
  await page.getByRole("searchbox").fill("vibration");
  await page.getByText("No matching pages").waitFor();
  await button(page, "Close pages").click();
  await button(page, "Add layer").click();
  await saved(page);
  assert.equal(await page.locator("[data-layer-id]").count(), 2);
  await openPanel(page);
  await button(page, "Move to Trash").click();
  await page
    .getByRole("dialog", { name: /Move .* to Trash/ })
    .getByRole("button", { name: "Move to Trash" })
    .click();
  await page.getByRole("dialog").first().waitFor({ state: "hidden" });
  await openPanel(page);
  await page.getByText("Trash (1)").click();
  await button(page, "Restore My local medical chart").click();
  await button(page, "Pages, My local medical chart").waitFor();
  assert.equal(await page.locator("[data-layer-id]").count(), 2);
  assert.deepEqual(requests, []);
});

test("reuses verified assets, keeps the selected revision and opens a corrected match at the latest revision", async (t) => {
  const app = await launch(t);
  await app.install();
  const { page } = await app.signed();
  const resources = [];
  page.on("request", (req) => {
    if (req.url().includes("/resources/")) resources.push(req.url());
  });
  await openReport(page);
  const chooser = page.getByLabel("Background revision");
  const first = await chooser.inputValue();
  assert.equal(resources.length, 3);
  await refresh(page);
  assert.equal(resources.length, 3);
  const next = await app.publish(await correction());
  await refresh(page);
  assert.equal(await chooser.inputValue(), first);
  assert.equal(resources.length, 5);
  assert.equal(new Set(resources).size, 5);
  await browse(page);
  assert.deepEqual(await search(page, "occurred at 60 s"), []);
  const [[id, field, revision, excerpt]] = await search(page, "occurred at 120 s");
  assert.equal(id, "vib");
  assert.equal(field, "report");
  assert.equal(revision, next.revision);
  assert.match(excerpt, /occurred at 120 s/);
  await row(page).press("Enter");
  await canvas(page).waitFor();
  assert.equal(await chooser.inputValue(), revision);
  assert.equal(resources.length, 5);
  await browse(page);
  await page.waitForFunction(
    () => document.activeElement.closest("[data-page-id]")?.dataset.pageId === "vib",
  );
});

test("late and corrupt downloads cannot install an obsolete report or replace a browser page", async (t) => {
  const app = await launch(t);
  await app.install();
  const { page } = await app.signed();
  const gate = Promise.withResolvers(),
    entered = Promise.withResolvers();
  await page.route(
    "**/resources/layout",
    async (route) => {
      const response = await route.fetch();
      entered.resolve();
      await gate.promise;
      await route.fulfill({ response }).catch(() => {});
    },
    { times: 1 },
  );
  await row(page).click();
  await entered.promise;
  await button(page, "This browser").click();
  gate.resolve();
  await title(page).waitFor();
  assert.equal(await page.getByLabel("Background revision").count(), 0);
  await analyses(page);
  await listReady(page);
  await page.route(
    "**/resources/layout",
    async (route) => {
      const response = await route.fetch();
      const bytes = await response.body();
      bytes[0] ^= 1;
      await route.fulfill({ response, body: bytes });
    },
    { times: 1 },
  );
  await row(page).click();
  await button(page, "Reconnect").waitFor();
  assert.equal(await canvas(page).count(), 0);
  assert(!/Bearing|Sam|VIB-17/.test(await page.locator("body").innerText()));
  await button(page, "Reconnect").click();
  await listReady(page);
  await openReport(page);
});
