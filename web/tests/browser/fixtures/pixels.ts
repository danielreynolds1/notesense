import { assert, expect } from "vitest";
import type { Locator } from "vitest/browser";

// Sample the browser's composited surface, including the real SVG paint order.
export async function pixels(canvas: Locator) {
  const base64 = await canvas.screenshot({ save: false });
  const image = new Image();
  image.src = "data:image/png;base64," + base64;
  await image.decode();
  const bitmap = document.createElement("canvas");
  bitmap.width = image.width;
  bitmap.height = image.height;
  const context = bitmap.getContext("2d", { willReadFrequently: true });
  assert.isNotNull(context);
  context.drawImage(image, 0, 0);
  const scale = bitmap.width / canvas.element().getBoundingClientRect().width;
  return (x: number, y: number) => {
    const left = Math.floor(bitmap.width / 2 + x * scale);
    const top = Math.floor(bitmap.height / 2 + y * scale);
    return Array.from(context.getImageData(left, top, 1, 1).data.slice(0, 3));
  };
}

export function expectColour(sample: number[], expected: number[]) {
  // An 8-bit compositor can round the source alpha and the blended channel separately.
  for (const [index, channel] of sample.entries()) {
    const value = expected[index];
    assert.isDefined(value);
    expect(Math.abs(channel - value), "RGB " + sample.join(", ")).toBeLessThanOrEqual(2);
  }
}
