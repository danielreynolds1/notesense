import assert from "node:assert/strict";
import { button } from "./production.mjs";
const canvas = (tab) => tab.getByRole("application");

// Drive the real navigation controls. Use a known camera independently of
// the saved preference so projection and persistence cannot mask each other.
export async function camera(tab, x, y, zoom = 1) {
  if (await button(tab, "Pan").count()) await button(tab, "Pan").click();
  await button(tab, "Reset view").click();
  await canvas(tab).focus();
  for (const [amount, positive, negative] of [
    [x, "Right", "Left"],
    [y, "Down", "Up"],
  ]) {
    for (let n = 0; n < Math.abs(amount) / 64; n++)
      await tab.keyboard.press("Arrow" + (amount > 0 ? positive : negative));
  }
  for (const level of [1.25, 1.5, 1.75, 2, 2.5, 3, 4, 6, 8]) {
    if (level > zoom) break;
    await button(tab, "Zoom in").click();
  }
  await tab.getByText(zoom * 100 + "%", { exact: true }).waitFor();
  const rect = await canvas(tab).boundingBox();
  assert.ok(rect);
  return { x, y, zoom, rect };
}

export function point({ x, y, zoom, rect }, px, py) {
  return [rect.x + rect.width / 2 + (px - x) * zoom, rect.y + rect.height / 2 + (py - y) * zoom];
}
