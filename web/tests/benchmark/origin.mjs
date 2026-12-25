import assert from "node:assert/strict";
import { resolve } from "node:path";
import { build } from "vite";

export async function bundle(entry) {
  const { output } = await build({
    logLevel: "error",
    build: {
      write: false,
      rolldownOptions: {
        input: resolve("tests/benchmark", entry),
        output: { codeSplitting: false, format: "iife" },
      },
    },
  });
  const script = output.find((file) => file.type === "chunk" && file.isEntry);
  const css = output.find((file) => file.fileName.endsWith(".css"));
  assert.ok(script);
  return { script, css };
}

// An intercepted origin gives sibling tabs shared, isolated IndexedDB and Web
// Locks. No web server or permissions on the developer's own site are needed.
export async function originHarness(context, entry, origin = "https://notesense.test") {
  const { script, css } = await bundle(entry);
  await context.route(origin + "/**", (route) =>
    route.fulfill({
      contentType: "text/html",
      body: '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="root"></div></body></html>',
    }),
  );
  return async () => {
    const page = await context.newPage();
    page.on("pageerror", (error) => console.error(error));
    await page.goto(origin);
    if (css) await page.addStyleTag({ content: css.source });
    await page.addScriptTag({ content: script.code });
    return page;
  };
}
