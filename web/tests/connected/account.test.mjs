import assert from "node:assert/strict";
import { test } from "node:test";
import { button, launch, openPanel, select, session, signIn, rename } from "./fixture.mjs";

test("anonymous writing, provider failure and deliberate switching keep browser notes private", async (t) => {
  const { app, device, advance } = await launch(t);
  const { open, context } = await device();
  const sent = [];
  context.on("request", (request) => {
    if (/\/api\/v1\/(?:search|pages\/|uploads)/.test(request.url())) sent.push(request.url());
  });
  const page = await open();
  await rename(page, "My browser page");
  await openPanel(page);
  await page.getByRole("searchbox").fill("private query");
  app.config.invalid = "nonce";
  await signIn(page, true);
  await page
    .getByText(/Sign-in failed/)
    .first()
    .waitFor();
  app.config.invalid = "";
  await signIn(page);
  const alice = await session(page);
  assert.match(alice.label, /Alice/);
  assert.equal(await button(page, "This browser").getAttribute("aria-pressed"), "true");
  await select(page);
  await button(page, /Save details, Temporary page/).waitFor();
  await openPanel(page);
  assert.equal(await page.getByText("My browser page", { exact: true }).count(), 0);
  await select(page, false);
  await button(page, "Pages, My browser page").waitFor();
  assert.deepEqual(sent, []);
  await select(page);
  await rename(page, "Private account page");
  await page.reload();
  await button(page, "Pages, Private account page").waitFor();
  advance(8 * 24 * 3600 * 1000);
  await page.reload();
  await button(page, "Pages, Private account page").waitFor();
  await openPanel(page);
  await button(page, "Sign in again").waitFor();
  await signIn(page);
  assert.equal((await session(page)).owner, alice.owner);
});

test("install the complete static shell, retain it on an interrupted update and start offline", async (t) => {
  const { webRoot, device } = await launch(t);
  const { context, open } = await device();
  const page = await open();
  await signIn(page);
  await select(page);
  await rename(page, "My offline lesson");
  await page.waitForFunction(() => !!navigator.serviceWorker.controller);
  const inventory = () =>
    page.evaluate(async () =>
      Promise.all(
        (await caches.keys()).map(async (name) => ({
          name,
          paths: (await (await caches.open(name)).keys())
            .map((r) => new URL(r.url).pathname)
            .sort(),
        })),
      ),
    );
  const initial = await inventory();
  assert.equal(initial.length, 1);
  assert.match(initial[0].name, /^notesense-shell-/);
  const { readFile, rename: move } = await import("node:fs/promises");
  const { join } = await import("node:path");
  const assets = JSON.parse(await readFile(join(webRoot, "shell.json"), "utf8"));
  assert.deepEqual(
    initial[0].paths,
    ["/", "/eraser.svg", "/notesense.svg", ...assets.map((key) => "/" + key)].sort(),
  );
  assert(!initial[0].paths.some((path) => /api|callback|search|account/.test(path)));
  const chunk = join(
    webRoot,
    assets.find((name) => name.includes("worker-")),
  );
  await move(chunk, chunk + ".missing");
  assert.equal(
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.ready;
      try {
        await reg.update();
        return "unexpected";
      } catch {
        return "interrupted";
      }
    }),
    "interrupted",
  );
  assert.deepEqual(await inventory(), initial);
  await context.setOffline(true);
  await page.close();
  const restarted = await open();
  await button(restarted, "Pages, My offline lesson").waitFor();
  await openPanel(restarted);
  await restarted.getByText(/Alice.*Offline/).waitFor();
});

test("offline sign-out locks all tabs and restart, then the same owner alone can reopen unsent work", async (t) => {
  const { app, device } = await launch(t);
  const { context, open } = await device();
  const first = await open();
  await signIn(first);
  await select(first);
  const other = await open();
  await openPanel(other);
  if ((await button(other, "Account").getAttribute("aria-pressed")) === "false")
    await select(other);
  else await button(other, "Close pages").click();
  await first.waitForFunction(() => !!navigator.serviceWorker.controller);
  await context.setOffline(true);
  await rename(first, "A private change");
  await openPanel(first);
  await button(first, "Sign out").click();
  await button(first, "Pages, Untitled page").waitFor();
  await openPanel(other);
  await button(other, "Sign in").waitFor();
  assert.equal(await button(other, "Account").count(), 0);
  await first.close();
  await other.close();
  const next = await open();
  await openPanel(next);
  await button(next, "Sign in").waitFor();
  assert.equal(await button(next, "Account").count(), 0);
  const revoked = next.waitForResponse((r) => r.url().endsWith("/api/v1/sign-out"));
  await context.setOffline(false);
  assert.equal((await revoked).status(), 204);
  assert.equal(await session(next), null);
  app.config.subject = "Bob";
  await signIn(next);
  await select(next);
  await button(next, /Save details, Temporary page/).waitFor();
  await openPanel(next);
  assert.equal(await next.getByText("A private change", { exact: true }).count(), 0);
  await button(next, "Sign out").click();
  await openPanel(next);
  app.config.subject = "Alice";
  await signIn(next);
  await select(next);
  await button(next, "Pages, A private change").waitFor();
});
