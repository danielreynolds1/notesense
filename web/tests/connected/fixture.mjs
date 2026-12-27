import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium } from "playwright";
import {
  approvalFor,
  directory,
  dynamics,
  isolated,
  openStore,
  operatorFixture,
  tenant,
  testGroup,
} from "../../../server/dist/tests/service.js";
import { startProcess } from "./process.mjs";
import { openReview } from "../../operator/review.mjs";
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
const prepared = new Map();
export async function convert(name, source) {
  if (!prepared.has(source)) {
    const review = await openReview({ name, base64: Buffer.from(source).toString("base64") }, true);
    try {
      prepared.set(source, review.report);
    } finally {
      await review.close();
    }
  }
  return prepared.get(source);
}
export const bearing = () => convert("bearing.html", bearingWithSetup());
export const correction = () =>
  convert("corrected.md", readFileSync("tests/fixtures/bearing-vibration.md", "utf8"));

export async function launch(t, { seed, transport } = {}) {
  const root = await mkdtemp(join(tmpdir(), "ns-web-"));
  const { database, drop } = await isolated(),
    history = join(root, "journal");
  const dir = await directory(),
    operator = operatorFixture(root);
  const browser = await chromium.launch(),
    errors = [];
  let app, url;
  t.after(async () => {
    await browser.close();
    await app?.close();
    await dir.close();
    await drop();
    await rm(root, { recursive: true, force: true });
    assert.deepEqual(errors, []);
  });
  const setup = seed
    ? await seed(database, history)
    : await (await openStore(database, tenant)).end();
  async function start(candidates, settings = {}) {
    await app?.close();
    app = await startProcess(
      new URL(dir.provider.directory.endpoint).origin,
      {
        database,
        history,
        tenant,
        webRoot: resolve("dist"),
        operator: operator.options,
        ...(candidates && { candidates }),
        ...settings,
      },
      transport,
    );
    url = app.url;
    dir.provider.origin = url;
  }
  await start();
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
  const inspect = (analysis) => operator.send({ operation: "inspect", analysis });
  async function grants(groups = [dynamics, testGroup], analysis = "VIB-17") {
    const { expected, epoch } = await inspect(analysis);
    return operator.send(
      { operation: "grants", epoch, analysis, expected, groups, mutation: randomUUID() },
      operator.admin,
    );
  }
  async function publish(report, analysis = "VIB-17", page = "vib", title = "Bearing vibration") {
    const { expected, epoch, pages } = await inspect(analysis);
    const target = {
      analysis,
      page,
      title,
      head: pages.find((p) => p.id === page)?.latest ?? null,
      grantVersion: expected,
    };
    const approval = approvalFor(target, report);
    await operator.send({ operation: "stage", report, target, approval });
    return operator.send({ operation: "publish", approval, epoch, mutation: randomUUID() });
  }
  async function install(report) {
    await publish(report ?? (await bearing()));
    await grants();
  }
  return {
    device,
    signed,
    login,
    dir,
    browser,
    root,
    database,
    history,
    setup,
    start,
    stop: () => app.close(),
    publish,
    grants,
    install,
    operator,
    inspect,
    get url() {
      return url;
    },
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
