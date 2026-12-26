import assert from "node:assert/strict";
import { mkdtemp, rm, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium } from "playwright";
import { connected } from "../../../server/dist/tests/connected.js";

export const button = (page, name) => page.getByRole("button", { name, exact: true });
export const title = (page) => button(page, /^Pages, /);
export const saved = (page) => button(page, /^Save details, Saved locally/).waitFor();
export const openPanel = async (page) => {
  await title(page).click();
  await page.getByRole("searchbox").waitFor();
};
export async function select(page, account = true) {
  if (!(await page.getByRole("dialog").isVisible())) await openPanel(page);
  const target = button(page, account ? "Account" : "This browser");
  if ((await target.getAttribute("aria-pressed")) === "true")
    await button(page, "Close pages").click();
  else await target.click();
  await page.getByRole("searchbox").waitFor({ state: "hidden" });
  await title(page).waitFor();
}
export async function signIn(page, failed = false) {
  if (!(await page.getByRole("dialog").isVisible())) await openPanel(page);
  const response = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/v1/callback");
  await button(page, /^Sign in( again)?$/).click();
  await response;
  await page.waitForLoadState();
  await openPanel(page);
  await button(page, failed ? "Sign in" : "Account").waitFor();
}
export async function rename(page, title) {
  await openPanel(page);
  await button(page, "Rename page").click();
  await page.getByRole("textbox", { name: "Page title" }).fill(title);
  await button(page, "Rename").click();
  await button(page, "Close pages").click();
  await saved(page);
}
export const session = (page) =>
  page.evaluate(async () => (await (await fetch("/api/v1/session")).json()).account);
export async function launch(t) {
  const root = await mkdtemp(join(tmpdir(), "notesense-browser-"));
  const data = join(root, "accounts"),
    webRoot = join(root, "editor");
  await cp("dist", webRoot, { recursive: true });
  let time = Date.now();
  const app = await connected(data, () => time, webRoot);
  const browser = await chromium.launch();
  const errors = [];
  t.after(async () => {
    await browser.close();
    await app.close();
    await rm(root, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  });
  async function device(options = {}) {
    const context = await browser.newContext({
      viewport: { width: 1100, height: 800 },
      ...options,
    });
    context.setDefaultTimeout(6000);
    context.on("weberror", (event) => errors.push(event.error().message));
    async function open() {
      const page = await context.newPage();
      await page.goto(app.url);
      await title(page).waitFor();
      return page;
    }
    return { context, open };
  }
  return {
    root,
    data,
    webRoot,
    app,
    device,
    advance: (duration) => {
      time += duration;
    },
  };
}

// Playwright's waitForFunction tests a returned promise for truthiness before
// it resolves. Await each IndexedDB observation before deciding to move on.
export async function waitForStorage(check, description, timeout = 6000) {
  const deadline = performance.now() + timeout;
  while (!(await check())) {
    assert.ok(performance.now() < deadline, "Timed out waiting for " + description);
    await delay(50);
  }
}

export async function readRows(page, name, store) {
  return page.evaluate(
    async ({ name, store }) => {
      function get(operation) {
        return new Promise((resolve, reject) => {
          operation.onsuccess = () => resolve(operation.result);
          operation.onerror = () => reject(operation.error);
        });
      }
      if (!(await indexedDB.databases()).some((db) => db.name === name)) return [];
      const db = await get(indexedDB.open(name));
      try {
        return await get(db.transaction(store).objectStore(store).getAll());
      } finally {
        db.close();
      }
    },
    { name, store },
  );
}
export async function preview(
  page,
  append = false,
  path = append ? "tests/fixtures/bearing-vibration.md" : "tests/fixtures/bearing-vibration.html",
) {
  await openPanel(page);
  await button(page, append ? "Import background revision" : "Import document").click();
  await page.getByLabel("Document file").setInputFiles(path);
  await page.getByRole("region", { name: "Document preview" }).waitFor();
}
export async function accept(page, append = false) {
  await button(page, append ? "Add revision" : "Create page").click();
  await page.getByRole("searchbox").waitFor({ state: "hidden" });
  await saved(page);
}
export async function copy(page, fresh = false) {
  await button(page, "Copy to account").click();
  await button(page, "Copy page").click();
  if (fresh) await button(page, "Copy with a new ID").click();
  await page.getByRole("searchbox").waitFor({ state: "hidden" });
  await saved(page);
}

export const synced = async (page) => {
  try {
    await button(page, /^Save details, Saved locally, Synced/).waitFor({ timeout: 10000 });
  } catch (error) {
    const info = await page.locator("body").innerText();
    throw new Error(info.slice(0, 400), { cause: error });
  }
};
export async function signed(device) {
  const { context, open } = await device();
  const page = await open();
  await signIn(page);
  await select(page);
  return { page, context, open, name: "notesense-account-" + (await session(page)).owner };
}
export async function dot(page) {
  await button(page, "Pen").click();
  await page.getByRole("application").click();
  await saved(page);
}
export async function current(page, title) {
  await page.getByRole("list", { name: "Recent pages" }).getByText(title, { exact: true }).click();
  await page.getByRole("searchbox").waitFor({ state: "hidden" });
  await button(page, "Pages, " + title).waitFor();
}

export const trashList = (page) => page.getByRole("list", { name: "Trashed pages" });
export const recent = (page) => page.getByRole("list", { name: "Recent pages" });
export async function showTrash(page) {
  if (!(await page.getByRole("searchbox").isVisible())) await openPanel(page);
  if (!(await trashList(page).isVisible()))
    await page.locator("summary").filter({ hasText: /Trash/ }).click();
  await trashList(page).waitFor();
}
export async function removePage(page) {
  if (!(await page.getByRole("searchbox").isVisible())) await openPanel(page);
  await button(page, "Move to Trash").click();
  await button(page.getByRole("dialog", { name: /Move .* to Trash/ }), "Move to Trash").click();
  await page.getByRole("searchbox").waitFor({ state: "hidden" });
}
export async function reauthenticate(page) {
  if (!(await page.getByRole("searchbox").isVisible())) await openPanel(page);
  const redirect = page.waitForResponse((r) => r.url().includes("/api/v1/callback"));
  await button(page, "Sign in again").click();
  await redirect;
  await title(page).waitFor();
}
export async function refreshSync(page) {
  if (!(await page.getByRole("searchbox").isVisible())) await openPanel(page);
  const done = page.waitForResponse((res) => res.url().includes("/api/v1/changes?"));
  await button(page, "Retry sync").click();
  await done;
}

export async function textNote(page, value) {
  await button(page, "Text").click();
  await page.getByRole("application").click();
  await page.locator(".ProseMirror").waitFor();
  await page.keyboard.insertText(value);
  await page.keyboard.press("Escape");
  await saved(page);
}
export async function query(page, value, online = true) {
  if (!(await page.getByRole("searchbox").isVisible())) await openPanel(page);
  await page.getByRole("searchbox").fill(value);
  const result = page.locator(
    'ul[aria-label="Recent pages"][data-search-state="' + (online ? "online" : "local") + '"]',
  );
  await result.waitFor({ state: "attached" });
  return result
    .locator("li")
    .evaluateAll((nodes) => nodes.map((el) => [el.dataset.pageId, el.dataset.field]));
}
