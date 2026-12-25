import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { environment, harness, percentiles, round, summary } from "./harness.mjs";

const openPage = await harness("compare.tsx", [
  { find: /^\.\/LayerStack$/, replacement: resolve("tests/benchmark/renderers.tsx") },
]);

async function pixels(page) {
  const png = await page.getByRole("application").screenshot();
  return page.evaluate(async (encoded) => {
    const image = new Image();
    image.src = "data:image/png;base64," + encoded;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const rgb = (x, y) => [...ctx.getImageData(420 + x, 300 + y, 1, 1).data].slice(0, 3);
    const dot = Array.from({ length: 8 }, (_, i) => rgb(i - 4, -100)[0]).filter(
      (r) => r < 200,
    ).length;
    return {
      dot,
      ink: rgb(0, 0),
      once: rgb(-60, 4),
      retraced: rgb(20, 4),
      twice: rgb(60, 4),
      crossed: rgb(0, 60),
      white: rgb(0, 120),
    };
  }, png.toString("base64"));
}

async function compare(browser, renderer) {
  const page = await openPage(browser);
  try {
    const { first, normal, doubled, hide, show, ink, taps } = await page.evaluate(
      (kind) => window.run(kind),
      renderer,
    );
    const colour = await pixels(page);
    assert.equal(colour.dot, 2);
    assert.deepEqual(colour.once, colour.retraced);
    assert.ok(colour.ink[0] < 120 && colour.twice[2] < colour.once[2]);
    assert.ok(Math.abs(colour.crossed[2] - colour.once[2]) <= 2);
    assert.equal(ink.points, 601);
    const single = ({ commit, frame }) => [round(commit), round(frame)];
    console.log(
      renderer,
      JSON.stringify({
        initial: single(first),
        pan100: summary(normal.pan),
        wheel100: summary(normal.zoom),
        pan200: summary(doubled.pan),
        wheel200: summary(doubled.zoom),
        hide: single(hide),
        show: single(show),
        taps: single(taps),
        press: single(ink.press),
        preview: percentiles(ink.commits),
        intervals: percentiles(ink.intervals),
        over25ms: ink.intervals.filter((n) => n > 25).length,
        previews: ink.commits.length,
        release: single(ink.release),
        colour,
      }),
    );
  } finally {
    await page.close();
  }
}

const browser = await chromium.launch();
try {
  environment(browser);
  for (const renderer of ["svg", "canvas"]) await compare(browser, renderer);
} finally {
  await browser.close();
}
