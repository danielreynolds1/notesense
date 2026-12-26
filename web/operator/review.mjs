import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { build } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
let bundle;
async function compile() {
  const { output } = await build({
    root,
    logLevel: "error",
    build: {
      write: false,
      rolldownOptions: {
        input: resolve(root, "operator/preview.tsx"),
        output: { codeSplitting: false, format: "es" },
      },
    },
  });
  return output;
}
// No listener, provider session, or operator secret is exposed to Chromium.
// The only documents it may request are the bundled viewer and its worker.
export async function openReview(source, headless = false) {
  bundle ??= compile();
  const output = await bundle;
  const browser = await chromium.launch({
    headless,
    env: { PATH: process.env.PATH, HOME: process.env.HOME },
  });
  try {
    const page = await browser.newPage({
      viewport: { width: 1100, height: 850 },
      serviceWorkers: "block",
    });
    const origin = "https://operator.invalid";
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/")
        return route.fulfill({
          contentType: "text/html",
          body: '<!doctype html><html><head><meta charset="utf-8"><title>NoteSense · Review publication</title></head><body><div id="root"></div></body></html>',
        });
      const file = output.find((f) => "/" + f.fileName === url.pathname);
      if (!file) return route.abort();
      return route.fulfill({
        contentType: "application/javascript",
        body: file.code ?? file.source,
      });
    });
    await page.goto(origin);
    const css = output.find((f) => f.fileName.endsWith(".css"));
    if (css) await page.addStyleTag({ content: css.source });
    await page.addScriptTag({
      type: "module",
      url: origin + "/" + output.find((f) => f.isEntry).fileName,
    });
    const report = await page.evaluate((input) => window.convert(input), source);
    return {
      report,
      page,
      confirm: (stage) => page.evaluate((value) => window.review(value), stage),
      close: () => browser.close(),
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}
