import test from "node:test";
import assert from "node:assert/strict";
import {
  add,
  analyses,
  api,
  browse,
  button,
  canvas,
  committed,
  correction,
  launch,
  listReady,
  openReport,
  refresh,
  repositorySaved,
  replaceText,
  row,
  search,
  stroke,
  title,
  write,
} from "./fixture.mjs";

const status = (page) => page.getByRole("status", { name: "Repository save status" });
const view = async (page) => (await api(page, "/pages/vib")).body;
const marks = (page) => page.locator("[data-stroke-id]");
const body = (page) => page.locator("body").innerText();
const edit = (page) => page.locator("[contenteditable=true]");
const selectLayer = async (page, id) =>
  page.locator('[data-layer-id="' + id + '"] button[aria-pressed]').click();

async function hold(page, path, { commit = true, drop = false } = {}) {
  const ready = Promise.withResolvers(),
    release = Promise.withResolvers(),
    done = Promise.withResolvers();
  await page.route(
    "**/" + path,
    async (route) => {
      try {
        const response = commit ? await route.fetch() : undefined;
        if (response) assert.equal(response.status(), 200);
        ready.resolve(route.request().postDataJSON());
        await release.promise;
        if (drop) await route.abort();
        else await route.fulfill({ response });
      } finally {
        done.resolve();
      }
    },
    { times: 1 },
  );
  return {
    ready: ready.promise,
    release: async () => {
      release.resolve();
      await done.promise;
    },
  };
}

for (const commit of [false, true])
  test(
    "save interrupted " +
      (commit ? "after" : "before") +
      " commit keeps the mutation and dependent edit across reconnect",
    async (t) => {
      const app = await launch(t);
      await app.install();
      const { page } = await app.signed();
      const mei = (await app.signed("Mei")).page;
      await openReport(page);
      await openReport(mei);
      const id = (await add(page)).edits[0].id;
      await add(mei);
      const requests = [];
      page.on("request", (req) => {
        if (req.url().endsWith("/commits")) requests.push(req.postDataJSON());
      });
      const call = await hold(page, "commits", { commit, drop: true });
      await stroke(page);
      const first = await call.ready;
      assert.equal(await status(page).innerText(), "Awaiting acknowledgement");
      await stroke(page, 0.35, 0.35);
      assert.equal(requests.length, 1);
      assert.equal(await marks(page).count(), 2);
      assert.equal((await view(mei)).layers.find((l) => l.id === id).items.length, commit ? 1 : 0);
      await call.release();
      await button(page, "Reconnect").waitFor();
      assert.match(await body(page), /Save unconfirmed.*Reloading/);
      assert.doesNotMatch(await body(page), /VIB-17|Saved to repository|Bearing|Sam/);
      assert.equal(await canvas(page).count(), 0);
      const dismissed = Promise.withResolvers();
      page.once("dialog", async (dialog) => {
        const warning = dialog.message();
        await dialog.dismiss();
        dismissed.resolve(warning);
      });
      await button(page, "This browser").click();
      assert.match(await dismissed.promise, /not been acknowledged/);
      await button(page, "Reconnect").waitFor();
      await write(mei, "Mei added this after the interruption", 0.27, 0.25);
      await button(page, "Reconnect").click();
      await repositorySaved(page);
      assert.equal(requests.length, 3);
      assert.deepEqual(requests[1], first);
      assert.notEqual(requests[2].mutation, first.mutation);
      assert.notEqual(requests[2].edits[0].base, first.edits[0].base);
      assert.equal(requests[2].edits[0].put.length, 1);
      assert.equal(await marks(page).count(), 2);
      assert.match(await body(page), /Mei added this/);
      const layers = (await view(page)).layers;
      assert.equal(layers.find((l) => l.id === id).items.length, 2);
      assert.equal(layers.find((l) => l.id !== id).items.length, 1);
    },
  );

test("a definitively rejected save offers inspection and discard without a successful acknowledgement", async (t) => {
  const app = await launch(t);
  await app.install();
  const { page } = await app.signed();
  await openReport(page);
  await add(page, "Only me");
  await page.route(
    "**/commits",
    (route) => route.fulfill({ status: 400, json: { code: "invalid" } }),
    { times: 1 },
  );
  await write(page, "Unaccepted note", 0.38, 0.44, false);
  assert.equal(await status(page).innerText(), "Finish text to save");
  await page.keyboard.press("Escape");
  const dialog = page.getByRole("dialog", { name: "Review unsaved edits" });
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Save failed/);
  assert.match(await dialog.innerText(), /Unaccepted note/);
  assert.equal(await button(page, "Reapply my edits").count(), 0);
  await button(page, "Cancel").click();
  assert.equal(await status(page).innerText(), "Save failed");
  assert.equal((await view(page)).layers[0].items.length, 0);
  await button(page, "Review").click();
  await button(page, "Discard pending edits").click();
  assert.doesNotMatch(await body(page), /Unaccepted note/);
  await browse(page);
  assert.deepEqual(await search(page, "Unaccepted note"), []);
});

test("competing edits can be reviewed, cancelled, reapplied to the same item, or discarded without a fork", async (t) => {
  const app = await launch(t);
  await app.install();
  const first = (await app.signed()).page;
  await openReport(first);
  const id = (await add(first)).edits[0].id;
  const source = (await write(first, "Initial label")).edits[0].put[0][1].id;
  const second = (await app.signed()).page;
  await openReport(second);
  await selectLayer(second, id);
  await replaceText(first, "Accepted observation");
  await committed(first, () => stroke(first));
  const base = await view(first);
  await replaceText(second, "Personal correction", false);
  const dialog = second.getByRole("dialog", { name: "Review unsaved edits" });
  await dialog.waitFor();
  assert.match(await dialog.innerText(), /Accepted observation/);
  assert.match(await dialog.innerText(), /Personal correction/);
  await button(second, "Cancel").click();
  assert.equal(await status(second).innerText(), "Conflicting edits");
  assert.deepEqual(await view(first), base);
  await button(second, "Review").click();
  const retry = await committed(second, () => button(second, "Reapply my edits").click());
  assert.equal(retry.edits.length, 1);
  const [edit] = retry.edits;
  assert.equal(edit.base, base.layers[0].version);
  assert.equal(edit.id, id);
  assert.equal(edit.put.length, 1);
  assert.equal(edit.put[0][1].id, source);
  assert.deepEqual(edit.remove, []);
  assert.equal(await marks(second).count(), 1);
  assert.equal(await second.locator("[data-text-id]").textContent(), "Personal correction");
  await refresh(first);
  assert.equal(await first.locator("[data-text-id]").textContent(), "Personal correction");
  await replaceText(first, "Keep this version");
  await replaceText(second, "Drop this version", false);
  await dialog.waitFor();
  await button(second, "Discard pending edits").click();
  assert.equal(await second.locator("[data-text-id]").textContent(), "Keep this version");
  const current = await view(first);
  assert.equal(current.layers.length, 1);
  assert.deepEqual(
    current.layers[0].items.map(([item]) => item),
    base.layers[0].items.map(([item]) => item),
  );
  await replaceText(second, "One more edit");
  await refresh(first);
  assert.equal(await button(first, "Undo").getAttribute("aria-disabled"), "true");
  assert.match(await button(first, "Undo").getAttribute("title"), /another edit changed/);
  await canvas(first).focus();
  await first.keyboard.press("Control+z");
  assert.equal(await first.locator("[data-text-id]").textContent(), "One more edit");
  await browse(second);
  assert.equal(await second.locator("[data-page-id]").count(), 1);
  assert.deepEqual(await search(second, "Drop this version"), []);
  assert.equal((await search(second, "One more edit")).length, 1);
});

test("incremental refresh preserves draft, revision and camera, skips unchanged assets and supersedes late views", async (t) => {
  const app = await launch(t);
  await app.install();
  const { page } = await app.signed();
  const mei = (await app.signed("Mei")).page;
  await openReport(page);
  await openReport(mei);
  await add(page, "Only me");
  await add(mei);
  await committed(mei, () => stroke(mei));
  await refresh(page);
  const previous = await hold(page, "refresh");
  await button(page, "Refresh report").click();
  await previous.ready;
  await canvas(page).focus();
  await page.keyboard.press("ArrowRight");
  const centre = page.getByTitle("View centre"),
    chooser = page.getByLabel("Background revision");
  const start = await centre.innerText(),
    revision = await chooser.inputValue();
  await write(page, "Still typing", 0.2, 0.25, false);
  const active = await edit(page).elementHandle();
  const latest = await committed(mei, () => stroke(mei, 0.6, 0.6));
  const requested = [],
    images = [];
  page.on("request", (req) => {
    if (req.url().includes("/resources/")) images.push(req.url());
    if (req.url().endsWith("/items")) requested.push(req.postDataJSON().items);
  });
  await refresh(page);
  assert.deepEqual(images, []);
  const [entry] = latest.edits;
  assert.deepEqual(requested, [[[entry.id, entry.put[0][1].id]]]);
  assert.equal(await marks(page).count(), 2);
  assert.equal(await active.evaluate((node) => node.isConnected), true);
  await app.publish(await correction());
  await refresh(page);
  assert.equal(images.length, 2);
  assert.equal(requested.length, 1);
  assert.equal(await active.evaluate((node) => node.isConnected), true);
  assert.equal(await edit(page).innerText(), "Still typing");
  assert.equal(await centre.innerText(), start);
  assert.equal(await chooser.inputValue(), revision);
  await edit(page).focus();
  await page.keyboard.press("End");
  await page.keyboard.insertText(" after correction");
  await committed(page, () => page.keyboard.press("Escape"));
  await previous.release();
  await refresh(page);
  assert.match(await body(page), /Still typing after correction/);
  assert.equal(await marks(page).count(), 2);
  assert.equal(await chooser.inputValue(), revision);
  assert.equal(await chooser.locator("option").count(), 2);
  await refresh(mei);
  assert.doesNotMatch(await body(mei), /Still typing/);
});

test("a missing report resource prevents display of a partial page", async (t) => {
  const app = await launch(t);
  await app.install();
  const { page } = await app.signed();
  await page.route("**/resources/*", (route) =>
    route.request().url().endsWith("/layout")
      ? route.continue()
      : route.fulfill({ status: 404, json: { code: "missing" } }),
  );
  await row(page).click();
  await button(page, "Return to analyses").waitFor();
  assert.equal(await canvas(page).count(), 0);
  assert.doesNotMatch(await body(page), /Bearing|VIB-17|Sam/);
});

for (const who of ["Sam", "Mei"])
  test(
    "session expiry with pending private work reauthorises " + who + " without changing authorship",
    async (t) => {
      const app = await launch(t);
      await app.install();
      const { page, context } = await app.signed();
      await openReport(page);
      await add(page, "Only me");
      await write(page, "Original private label");
      const attempts = [];
      page.on("request", (r) => {
        if (r.url().endsWith("/commits")) attempts.push(r.postDataJSON());
      });
      await context.clearCookies();
      await replaceText(page, "Pending private label", false);
      await button(page, "Sign in").waitFor();
      assert.equal(attempts.length, 1);
      assert.match(await body(page), /session expired/);
      assert.doesNotMatch(await body(page), /private label|Bearing|VIB-17|Sam/);
      app.dir.config.person = who;
      await button(page, "Sign in").click();
      if (who === "Sam") {
        await repositorySaved(page);
        assert.deepEqual(attempts, [attempts[0], attempts[0]]);
        assert.match(await body(page), /Pending private label/);
        await browse(page);
        assert.deepEqual(await search(page, "private label"), [
          ["vib", "note", null, "Pending private label"],
        ]);
      } else {
        await listReady(page);
        assert.equal(attempts.length, 1);
        assert.equal(await button(page, "Return to open report").count(), 0);
        assert.deepEqual(await search(page, "private label"), []);
        await page.getByRole("searchbox").fill("");
        await listReady(page);
        await openReport(page);
        assert.equal(await page.locator("[data-layer-id]").count(), 0);
        assert(await button(page, "Undo").isDisabled());
        assert.doesNotMatch(await body(page), /private label|Sam/);
        const sam = (await app.signed("Sam")).page;
        assert.deepEqual(await search(sam, "private label"), [
          ["vib", "note", null, "Original private label"],
        ]);
      }
    },
  );
test("offline hides work and revocation prevents queued private edits, Undo and guessed receipt replay", async (t) => {
  const app = await launch(t);
  await app.install();
  const { page, context } = await app.signed();
  await openReport(page);
  const prior = await add(page, "Only me");
  const attempts = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/commits")) attempts.push(r.postDataJSON());
  });
  await write(page, "Hidden when disconnected", 0.3, 0.34, false);
  await context.setOffline(true);
  await button(page, "Reconnect").waitFor();
  assert.match(await body(page), /Save unconfirmed/);
  assert.doesNotMatch(await body(page), /Hidden when|Bearing|VIB-17|Sam/);
  assert.equal(await canvas(page).count(), 0);
  await app.grants([]);
  await context.setOffline(false);
  await button(page, "Reconnect").click();
  await button(page, "Return to analyses").waitFor();
  assert.doesNotMatch(await body(page), /Hidden when|Save unconfirmed|Bearing|VIB-17|Sam/);
  await page.keyboard.press("Control+z");
  assert.equal(attempts.length, 0);
  assert.deepEqual(await api(page, "/pages/vib/commits", prior), {
    status: 404,
    body: { code: "missing" },
  });
  await app.grants();
  await button(page, "Return to analyses").click();
  await listReady(page);
  await openReport(page);
  assert(await button(page, "Undo").isDisabled());
  assert.equal((await view(page)).layers[0].items.length, 0);
  await browse(page);
  await button(page, "This browser").click();
  await title(page).waitFor();
  await context.setOffline(true);
  await button(page, "Add layer").click();
  assert.equal(await page.locator("[data-layer-id]").count(), 2);
});
test("a backgrounded report is covered until a fresh grant check, including when a late refresh succeeds", async (t) => {
  const app = await launch(t);
  await app.install();
  const { page } = await app.signed();
  await openReport(page);
  await add(page, "Only me");
  await write(page, "Private return");
  const late = await hold(page, "refresh");
  await button(page, "Refresh report").click();
  await late.ready;
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })),
  );
  await page.getByText("Checking access…").waitFor();
  await app.grants([]);
  await late.release();
  assert.equal(await canvas(page).count(), 0);
  assert.doesNotMatch(await body(page), /Private return|Bearing|VIB-17/);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  await button(page, "Return to analyses").waitFor();
  assert.equal(await canvas(page).count(), 0);
  await button(page, "This browser").click();
  await title(page).waitFor();
});
test("cross-tab sign-out clears an open private view and rejects a pending response", async (t) => {
  const app = await launch(t);
  await app.install();
  const { page, open } = await app.signed();
  await openReport(page);
  await add(page, "Only me");
  await write(page, "Private hypothesis");
  const other = await open();
  await analyses(other);
  await listReady(other);
  const late = await hold(page, "refresh");
  await button(page, "Refresh report").click();
  await late.ready;
  await button(other, "Sign out").click();
  await button(page, "Sign in").waitFor();
  await button(other, "Sign in").waitFor();
  await late.release();
  assert.equal(await canvas(page).count(), 0);
  assert.doesNotMatch(await body(page), /Private hypothesis|Bearing|Sam|VIB-17/);
  await app.login(page, "Mei");
  await listReady(other);
  assert.equal(await button(page, "Return to open report").count(), 0);
  assert.deepEqual(await search(other, "Private hypothesis"), []);
});

test("an outstanding acknowledgement cannot block the next report after confirmed departure", async (t) => {
  const app = await launch(t);
  await app.install();
  await app.publish(await correction(), "VIB-17", "review", "Second page");
  const { page } = await app.signed();
  await openReport(page);
  await add(page);
  const old = await hold(page, "commits");
  await stroke(page);
  await old.ready;
  await browse(page);
  const alert = Promise.withResolvers();
  page.once("dialog", async (dialog) => {
    await dialog.accept();
    alert.resolve(dialog.message());
  });
  await openReport(page, "review");
  assert.match(await alert.promise, /not been acknowledged/);
  const next = await add(page, "Only me");
  await old.release();
  await write(page, "New report only");
  await refresh(page);
  const [layer] = (await api(page, "/pages/review")).body.layers;
  assert.equal(layer.id, next.edits[0].id);
  assert.equal(layer.items.length, 1);
  assert.equal(await marks(page).count(), 0);
  await browse(page);
  assert.deepEqual(await search(page, "New report only"), [
    ["review", "note", null, "New report only"],
  ]);
});
