import { readdir } from "node:fs/promises";
import { resolve } from "node:path";
import { bundle } from "./origin.mjs";

const origin = "https://notesense.test";

// Only the separate fixture tab imports test code. Editor tabs load the exact
// production build, with the same local origin across full browser restarts.
export async function production(context) {
  const files = new Set(await readdir("dist", { recursive: true }));
  context.setDefaultTimeout(8000);
  const blocked = [];
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.slice(1) || "index.html";
    if (url.origin !== origin || (path !== "fixture" && !files.has(path))) {
      blocked.push(url.href);
      return route.abort();
    }
    if (path === "fixture")
      return route.fulfill({
        contentType: "text/html",
        body: "<!doctype html><title>Fixture</title>",
      });
    return route.fulfill({ path: resolve("dist", path) });
  });
  const errors = [];
  context.on("weberror", (event) => errors.push(event.error().message));
  const { script } = await bundle("fixtures.ts");
  const fixture = await context.newPage();
  await fixture.goto(origin + "/fixture");
  await fixture.addScriptTag({ content: script.code });
  return {
    errors,
    blocked,
    seed: (kind) => fixture.evaluate((kind) => window.seed(kind), kind),
    inspect: (id) => fixture.evaluate((id) => window.inspectPage(id), id),
    worksheet: (title) => fixture.evaluate((title) => window.inspectWorksheet(title), title),
    damageDiagram: (key) => fixture.evaluate((key) => window.damageDiagram(key), key),
    seedNotes: (id) => fixture.evaluate((id) => window.seedNotes(id), id),
    counts: (id) => fixture.evaluate((id) => window.counts(id), id),
    remembered: (id, revision) =>
      fixture.evaluate(
        async ([id, revision]) => {
          const deadline = performance.now() + 5000;
          do {
            if ((await window.placeFor(id))?.revisionId === revision) return;
            await new Promise(requestAnimationFrame);
          } while (performance.now() < deadline);
          throw new Error("The selected revision did not reach IndexedDB.");
        },
        [id, revision],
      ),
    async open() {
      const page = await context.newPage();
      await page.goto(origin);
      await page.getByRole("application").waitFor();
      return page;
    },
  };
}

export const button = (page, name) => page.getByRole("button", { name, exact: true });
export const saved = (page) => button(page, "Save details, Saved locally").waitFor();
export const painted = (page) =>
  page
    .locator("[data-stroke-id],[data-text-id]")
    .evaluateAll((nodes) => nodes.map((node) => node.dataset.strokeId ?? node.dataset.textId));
