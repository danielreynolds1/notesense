import { assert, expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { Editor } from "../../src/ui/Editor";
import { choose } from "./fixtures/layerControls";
import { marksPage } from "./fixtures/marks";

test("the production renderer projects a round line and dot in layer order", async () => {
  const notes = marksPage(
    { left: -12, top: -2, right: 12, bottom: 2 },
    { left: -3, top: -3, right: 3, bottom: 3 },
  );
  const editor = await render(<Editor initialPage={notes} />);
  const surface = editor.getByRole("application").element();
  await expect.poll(() => surface.querySelectorAll("[data-stroke-id]").length).toBe(2);
  expect(surface.querySelectorAll("svg")).toHaveLength(1);
  const path = surface.querySelector("path");
  const dot = surface.querySelector("circle");
  assert.isNotNull(path);
  assert.isNotNull(dot);
  expect(path).toHaveAttribute("stroke-linecap", "round");
  expect(path).toHaveAttribute("stroke-linejoin", "round");
  expect(path.getTotalLength()).toBe(20);
  const original = path.outerHTML;
  const viewBox = path.ownerSVGElement?.getAttribute("viewBox");
  await editor.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => dot.getBoundingClientRect().width).toBe(7.5);
  expect(path.ownerSVGElement?.getAttribute("viewBox")).not.toBe(viewBox);
  expect(path.isConnected).toBe(true);
  expect(path.outerHTML).toBe(original);
  const frame = surface.getBoundingClientRect();
  const x = frame.left + frame.width / 2;
  const y = frame.top + frame.height / 2;
  expect(dot.getBoundingClientRect().left).toBe(x - 3.75);
  expect(document.elementFromPoint(x, y)).toBe(dot);
  // A point just past the line endpoint is covered by the round cap.
  expect(document.elementFromPoint(x + 14, y)).toBe(path);
  await choose("Layer 2", "Move down");
  expect(document.elementFromPoint(x, y)).toBe(path);
});

test("a stroke across the edge is clipped while a distant dot is omitted", async () => {
  const notes = marksPage(
    { left: -2000, top: -4, right: 0, bottom: 4 },
    { left: -2000, top: -4, right: -1992, bottom: 4 },
  );
  const editor = await render(<Editor initialPage={notes} />);
  const surface = editor.getByRole("application").element();
  await expect.poll(() => surface.querySelectorAll("[data-stroke-id]").length).toBe(1);
  const path = surface.querySelector("path");
  assert.isNotNull(path);
  const { left, top, height } = surface.getBoundingClientRect();
  expect(document.elementFromPoint(left + 1, top + height / 2)).toBe(path);
  expect(getComputedStyle(surface).overflow).toBe("clip");
  expect(document.querySelector("main")?.scrollWidth).toBe(window.innerWidth);
});
