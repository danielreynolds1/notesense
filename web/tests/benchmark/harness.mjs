import assert from "node:assert/strict";
import os from "node:os";
import { resolve } from "node:path";
import { build } from "vite";

// Compile a production-mode harness entirely in memory. No sample content or
// instrumentation is imported by the application's normal build.
export async function harness(entry, alias = []) {
  const { output } = await build({
    logLevel: "error",
    resolve: { alias },
    build: {
      write: false,
      rolldownOptions: {
        input: resolve("tests/benchmark", entry),
        output: { codeSplitting: false },
      },
    },
  });
  const script = output.find((file) => file.type === "chunk" && file.isEntry);
  const css = output.find((file) => file.fileName.endsWith(".css"));
  assert.ok(script && css);
  return async (browser) => {
    const page = await browser.newPage({
      viewport: { width: 1120, height: 775 },
      deviceScaleFactor: 1,
    });
    page.on("pageerror", (error) => console.error(error));
    await page.setContent(
      '<!doctype html><html><head><meta charset="utf-8"></head><body></body></html>',
    );
    await page.addStyleTag({ content: css.source });
    await page.addScriptTag({ content: script.code });
    return page;
  };
}

export function environment(browser) {
  console.log(
    "Chromium",
    browser.version(),
    os.platform(),
    os.release(),
    os.cpus()[0].model,
    os.arch(),
    Math.round(os.totalmem() / 2 ** 30),
    "GiB",
  );
  console.log("Milliseconds. Single events [commit, next frame]. Distributions [median, p95].");
}

export const round = (n) => Math.round(n * 10) / 10;

export function percentiles(values) {
  const sorted = values.toSorted((a, b) => a - b);
  return [0.5, 0.95].map((p) => round(sorted[Math.ceil(sorted.length * p) - 1]));
}

export function summary(samples) {
  return {
    commit: percentiles(samples.map((s) => s.commit)),
    frame: percentiles(samples.map((s) => s.frame)),
  };
}
