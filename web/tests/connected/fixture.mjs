import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { dynamics, testGroup } from "../../../integration/directory.mjs";
import { service } from "../../../integration/service.mjs";
import { pipeline } from "../../../integration/pipeline.mjs";
import { bearingWithSetup } from "../fixtures/bearing.mjs";

export const button = (page, name) => page.getByRole("button", { name, exact: true });
export const title = (page) => button(page, /^Pages, /);
export const canvas = (page) => page.getByRole("application", { name: "Page canvas" });
export const rows = (page) => page.locator("ul[data-search-state=online] li");
export const row = (page, id = "vib") => page.locator('[data-page-id="' + id + '"] button');
export const listReady = (page) =>
  page.locator("ul[data-search-state=online]").waitFor({ state: "attached" });
export const saved = (page) => button(page, /^Save details, Saved locally/).waitFor();
export const repositorySaved = (page) =>
  page.getByText("Saved to repository", { exact: true }).waitFor();
export const openPanel = async (page) => {
  await title(page).click();
  await page.getByRole("searchbox").waitFor();
};
export async function rename(page, name) {
  await openPanel(page);
  await button(page, "Rename page").click();
  await page.getByRole("textbox", { name: "Page title" }).fill(name);
  await button(page, "Rename").click();
  await button(page, "Close pages").click();
  await saved(page);
}
export async function analyses(page) {
  await openPanel(page);
  await button(page, "Analyses").click();
}
export async function browse(page) {
  await button(page, /^Analyses, /).click();
  await listReady(page);
}
export async function openReport(page, id = "vib") {
  await row(page, id).click();
  await button(page, "Refresh report").waitFor();
  await canvas(page).waitFor();
}
export async function search(page, value) {
  const input = page.getByRole("searchbox");
  await input.fill(value);
  await listReady(page);
  return rows(page).evaluateAll((elements) =>
    elements.map((el) => [
      el.dataset.pageId,
      el.dataset.field,
      el.dataset.revision ?? null,
      el.querySelector("[data-excerpt]")?.textContent,
    ]),
  );
}
export async function refresh(page) {
  const next = page.waitForResponse((r) => r.url().endsWith("/refresh"));
  await button(page, "Refresh report").click();
  await next;
  await page.getByText("Refresh", { exact: true }).waitFor();
}
export async function committed(page, run) {
  const next = page.waitForResponse((r) => r.url().endsWith("/commits"));
  await run();
  const response = await next;
  assert.equal(response.status(), 200, await response.text());
  await repositorySaved(page);
  return response.request().postDataJSON();
}
export const add = (page, name = "Shared") =>
  committed(page, () => button(page, "Add " + name + " layer").click());
export async function write(page, text, x = 0.35, y = 0.4, finish = true) {
  await button(page, "Text").click();
  const box = await canvas(page).boundingBox();
  await page.mouse.click(box.x + x * box.width, box.y + y * box.height);
  const field = page.locator("[contenteditable=true]");
  await field.waitFor();
  await page.keyboard.insertText(text);
  if (finish) return committed(page, () => page.keyboard.press("Escape"));
}
export async function stroke(page, x = 0.56, y = 0.52) {
  await button(page, "Pen").click();
  const box = await canvas(page).boundingBox();
  const left = box.x + box.width * x,
    top = box.y + box.height * y;
  await page.mouse.move(left - 12, top);
  await page.mouse.down();
  await page.mouse.move(left + 12, top, { steps: 6 });
  await page.mouse.up();
}
export async function api(page, path, body) {
  return page.evaluate(
    async ({ path, body }) => {
      const { session } = await (await fetch("/api/v2/session")).json();
      const response = await fetch("/api/v2" + path, {
        method: body ? "POST" : "GET",
        headers: {
          "x-context": session.context,
          ...(body && { "x-csrf": session.csrf, "content-type": "application/json" }),
        },
        ...(body && { body: JSON.stringify(body) }),
      });
      return { status: response.status, body: await response.json() };
    },
    { path, body },
  );
}
export const convert = (name, source) => ({
  source,
  type: name.endsWith(".md") ? "text/markdown" : "text/html",
});
export const bearing = () => convert("bearing.html", bearingWithSetup());
export const correction = () =>
  convert("corrected.md", readFileSync("tests/fixtures/bearing-vibration.md", "utf8"));

export async function launch(t, { seed, transport } = {}) {
  const native = await service(t, { NOTESENSE_WEB_ROOT: resolve("dist") }, { seed, transport });
  const { dir, url } = native;
  let app = native.first;
  const browser = await chromium.launch(),
    errors = [];
  t.after(async () => {
    await browser.close();
    assert.deepEqual(errors, []);
  });
  async function start(overrides = {}) {
    await app.close();
    app = await native.launch(app.url, overrides);
  }
  async function device(options = {}) {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 880 },
      ...options,
    });
    context.setDefaultTimeout(7000);
    context.on("weberror", (event) => errors.push(event.error().message));
    async function open() {
      const page = await context.newPage();
      await page.goto(url);
      await title(page).waitFor();
      return page;
    }
    return { context, open, page: await open() };
  }
  async function login(page, who = "Sam") {
    dir.config.person = who;
    await button(page, "Sign in").click();
    try {
      await listReady(page);
    } catch (error) {
      throw new Error(
        "Sign-in error " +
          (await page.locator("body").innerText()).slice(0, 200) +
          " " +
          errors.join(),
        { cause: error },
      );
    }
  }
  async function signed(who = "Sam", options) {
    const dev = await device(options);
    await analyses(dev.page);
    await login(dev.page, who);
    return dev;
  }
  async function grants(groups = [dynamics, testGroup], analysis = "VIB-17") {
    return pipeline(native, analysis).grant(groups);
  }
  async function publish(report, analysis = "VIB-17", page = "vib", title = "Bearing vibration") {
    const api = pipeline(native, analysis, page);
    const { grantVersion: grants } = await api.context();
    const current = grants === "absent" ? {} : await api.metadata({ status: [200, 404] });
    return api.submit({ ...report, title, grants, revision: current.revision });
  }
  async function install(report = bearing()) {
    const receipt = await publish(report);
    await grants();
    return receipt;
  }
  return {
    ...native,
    device,
    signed,
    login,
    browser,
    start,
    stop: () => app.close(),
    publish,
    grants,
    install,
  };
}

export async function replaceText(page, value, finish = true) {
  await button(page, "Text").click();
  const rect = await page.locator("[data-text-id]").first().boundingBox();
  await page.mouse.click(rect.x + 5, rect.y + 5);
  await page.locator("[contenteditable=true]").waitFor();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.insertText(value);
  if (finish) return committed(page, () => page.keyboard.press("Escape"));
  await page.keyboard.press("Escape");
}
