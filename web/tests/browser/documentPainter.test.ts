import { expect, test, vi } from "vitest";
import { prepareDocument } from "../../src/importer/client";
import { documentPainter } from "../../src/ui/viewport/documentPainter";
import htmlReport from "../fixtures/bearing-vibration.html?raw";
import { project, type Viewport } from "../../src/model/viewport";
import type { Bounds } from "../../src/model/geometry";

const load = async (text = htmlReport) =>
  (
    await prepareDocument(
      { name: "bearing-vibration.html", format: "html", bytes: new TextEncoder().encode(text) },
      new AbortController().signal,
    )
  ).revision;

function centre(b: Bounds) {
  return { x: (b.left + b.right) / 2 + 0.25, y: (b.top + b.bottom) / 2 - 0.125 };
}
function pixels(canvas: HTMLCanvasElement) {
  return canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data;
}

test("only visible vector marks are painted with the same projection at each zoom and pixel ratio", async () => {
  const doc = await load();
  const phrase = doc.layout.drawings.find((d) => d.kind === "run" && d.text === "peak")!.bounds;
  const original = structuredClone(doc.layout);
  const painter = documentPainter(doc);
  const canvas = document.createElement("canvas");
  const context = canvas.getContext("2d")!;
  const bitmap = vi.spyOn(globalThis, "createImageBitmap");
  try {
    for (const zoom of [1.25, 8])
      for (const ratio of [1, 2]) {
        const view: Viewport = { centre: centre(phrase), size: { width: 320, height: 40 }, zoom };
        painter.paint(canvas, view, ratio);
        expect(canvas.width).toBe(320 * ratio);
        expect(canvas.height).toBe(40 * ratio);
        const { x, y } = project(view, { x: phrase.left, y: phrase.top });
        const word = context.getImageData(
          x * ratio,
          y * ratio,
          (phrase.right - phrase.left) * zoom * ratio,
          (phrase.bottom - phrase.top) * zoom * ratio,
        );
        expect(word.data.some((v, i) => i % 4 === 3 && v > 128)).toBe(true);
      }
    expect(doc.layout).toEqual(original);
    painter.paint(
      canvas,
      { centre: { x: 0, y: 300000 }, size: { width: 320, height: 700 }, zoom: 1 },
      1,
    );
    expect(pixels(canvas).some(Boolean)).toBe(false);
    expect(bitmap).not.toHaveBeenCalled();
  } finally {
    bitmap.mockRestore();
    painter.dispose();
  }
});

test("decode only visible illustrations, retain geometry and release bitmaps on leaving the view", async () => {
  const doc = await load();
  const diagram = doc.layout.drawings.find((d) => d.kind === "image")!.bounds;
  const canvas = document.createElement("canvas");
  const paint = documentPainter(doc);
  const close = vi.spyOn(ImageBitmap.prototype, "close");
  const view = { centre: centre(diagram), size: { width: 80, height: 40 }, zoom: 1 };
  try {
    paint.paint(canvas, view, 1);
    // The blue trace distinguishes a decoded graph from an empty image rectangle.
    await expect
      .poll(() =>
        pixels(canvas).some(
          (blue, i, rgba) => i % 4 === 2 && blue > rgba[i - 2]! + 80 && rgba[i + 1]! > 128,
        ),
      )
      .toBe(true);
    const before = canvas.toDataURL();
    paint.paint(canvas, view, 1);
    expect(canvas.toDataURL()).toBe(before);
    paint.paint(canvas, { ...view, centre: { x: 1000, y: 1000 } }, 1);
    expect(close).toHaveBeenCalledOnce();
    expect(pixels(canvas).some(Boolean)).toBe(false);
  } finally {
    close.mockRestore();
    paint.dispose();
  }
});

test("the viewport backing store stays bounded for very tall pages", async () => {
  const doc = await load('<div style="height:15000px">Heading</div>'.repeat(30));
  const painter = documentPainter(doc);
  const canvas = document.createElement("canvas");
  painter.paint(
    canvas,
    { centre: { x: -360, y: 40 }, size: { width: 320, height: 700 }, zoom: 1 },
    2,
  );
  expect(doc.layout.bounds.bottom).toBeGreaterThan(400000);
  expect(canvas.height).toBe(1400);
  expect(pixels(canvas).some(Boolean)).toBe(true);
  painter.dispose();
});

test("a missing diagram's border never paints below its saved rectangle at high zoom", async () => {
  const doc = await load('<img src="lost.png" width="100" height="40">');
  const { bounds } = doc.layout.drawings.find((d) => d.kind === "image")!;
  const canvas = document.createElement("canvas");
  const painter = documentPainter(doc);
  try {
    painter.paint(
      canvas,
      {
        size: { width: 320, height: 64 },
        zoom: 8,
        centre: { x: (bounds.left + bounds.right) / 2, y: bounds.bottom },
      },
      1,
    );
    const data = pixels(canvas);
    expect(data.subarray(0, 320 * 32 * 4).some(Boolean)).toBe(true);
    expect(data.subarray(320 * 32 * 4).some(Boolean)).toBe(false);
  } finally {
    painter.dispose();
  }
});
