import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build } from "vite";
import { bearingWithSetup } from "../fixtures/bearing.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const output = resolve(root, "../backend/tests/fixtures");
const inputs = {
  "bearing.html": bearingWithSetup(),
  "correction.md": readFileSync(resolve(root, "tests/fixtures/bearing-vibration.md")),
  "empty.md": "",
  "nul.html": "Result\0Heading",
  "utf8.md": Buffer.from([0xc3, 0x28]),
  "deep.html": "<div>".repeat(65) + "Reading" + "</div>".repeat(65),
};
const bundle = await build({
  root,
  logLevel: "error",
  build: {
    write: false,
    rolldownOptions: {
      input: resolve(root, "tests/reference/convert.ts"),
      output: { codeSplitting: false },
    },
  },
});
const browser = await chromium.launch();
const origin = "https://reference.invalid";
async function capture() {
  const page = await browser.newPage({ serviceWorkers: "block" });
  try {
    await page.route("**/*", (route) => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) return route.abort();
      if (url.pathname === "/")
        return route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
      const entry = bundle.output.find((f) => "/" + f.fileName === url.pathname);
      if (!entry) return route.abort();
      return route.fulfill({
        contentType: "application/javascript",
        body: entry.code ?? entry.source,
      });
    });
    await page.goto(origin);
    await page.addScriptTag({
      type: "module",
      url: origin + "/" + bundle.output.find((f) => f.isEntry).fileName,
    });
    const results = {};
    for (const [name, bytes] of Object.entries(inputs)) {
      const result = await page.evaluate(
        ([name, input]) => window.convert(name, input),
        [name, Buffer.from(bytes).toString("base64")],
      );
      if (["bearing.html", "correction.md"].includes(name)) {
        assert.equal(result.error, undefined);
        assert.deepEqual(
          result.layout.regions.map((r) => r.key),
          ["vibration-trace", "bearing-rms"],
        );
        assert.equal(result.images.length, name === "bearing.html" ? 2 : 1);
      } else assert.match(result.error, /UTF-8|empty|nesting/);
      results[name] = result;
    }
    return results;
  } finally {
    await page.close();
  }
}
try {
  const first = await capture();
  assert.deepEqual(first, await capture());
  mkdirSync(output, { recursive: true });
  function save(file, data) {
    const path = resolve(output, file);
    if (process.argv.includes("--update")) writeFileSync(path, data);
    else assert.deepEqual(readFileSync(path), Buffer.from(data), file);
  }
  for (const [name, result] of Object.entries(first)) {
    if (result.layout) {
      // Keep positions and line breaks. Font outlines also participate in the
      // repeatability check above, but independent shapers can number them differently.
      delete result.layout.outlines;
      for (const drawing of result.layout.drawings) delete drawing.glyphs;
      for (const [i, image] of result.images.entries()) {
        save(name + "." + i + ".png", Buffer.from(image.png, "base64"));
        delete image.png;
      }
    }
    console.log(name, result.fragments?.length ?? result.error);
  }
  save("conversion.json", JSON.stringify(first, null, 2) + "\n");
} finally {
  await browser.close();
}
