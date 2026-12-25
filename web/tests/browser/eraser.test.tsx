import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { initialTools } from "../../src/editor/tools";
import { eraserRadius } from "../../src/model/eraser";
import { createStroke, type Stroke } from "../../src/model/ink";
import { appendLayer, appendStroke, createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { choose } from "./fixtures/layerControls";
import { nextFrame, syntheticPointer } from "./fixtures/pointer";

const button = (name: string) => page.getByRole("button", { name, exact: true });
const first = createStroke("first", initialTools.highlighter, [
  { x: -120, y: 0 },
  { x: 120, y: 0 },
]);
const second = createStroke("second", { ...initialTools.highlighter, colour: "#ff4295" }, [
  { x: 0, y: -60 },
  { x: 0, y: 60 },
]);

async function openEraser(review: Stroke[], notes: Stroke[] = []) {
  let initial = appendLayer(createPage("page", "notes"), "review");
  for (const item of notes) initial = appendStroke(initial, "notes", item);
  for (const item of review) initial = appendStroke(initial, "review", item);
  const editor = await render(<Editor initialPage={initial} />);
  await button("Eraser").click();
  const target = editor.getByRole("application");
  const canvas = target.element();
  const marks = () =>
    Array.from(canvas.querySelectorAll("[data-stroke-id]"), (node) =>
      node.getAttribute("data-stroke-id"),
    );
  await expect.poll(marks).toEqual([...notes, ...review].map((stroke) => stroke.id));
  return { target, canvas, marks, editor };
}

test("a tap previews just the top highlight, tolerates jitter and leaves a miss unchanged", async () => {
  const { canvas, marks, target } = await openEraser([first, second]);
  const point = syntheticPointer(canvas);
  await expect.element(button("Eraser")).toHaveAttribute("aria-pressed", "true");
  await expect.element(target).toHaveAccessibleDescription(/Eraser.*whole strokes.*tap/i);
  expect(getComputedStyle(canvas).cursor).toContain("eraser.svg");
  point("pointerdown");
  await expect.poll(marks).toEqual(["first"]);
  point("pointermove", 3, 0);
  point("pointermove", 0, -2);
  await nextFrame();
  await nextFrame();
  expect(marks()).toEqual(["first"]);
  point("pointerup", 1, 0);
  await expect.poll(() => canvas.querySelector("image")).toBeNull();
  expect(marks()).toEqual(["first"]);
  await target.click({ position: { x: 24, y: 24 } });
  expect(marks()).toEqual(["first"]);
});

test("crossing the drag threshold sweeps through a stack even on returning to the press", async () => {
  const { canvas, marks } = await openEraser([first, second]);
  const point = syntheticPointer(canvas);
  point("pointerdown");
  await expect.poll(marks).toEqual(["first"]);
  point("pointermove", 3.25, 0);
  await expect.poll(marks).toEqual([]);
  point("pointermove", 0, 0);
  point("pointerup");
  await expect.poll(() => canvas.querySelector("image")).toBeNull();
  expect(marks()).toEqual([]);
});

test("a sparse sweep previews all crossed strokes, then Escape restores the original order", async () => {
  const lines = [-100, -50, 0, 50, 100].map((x) =>
    createStroke(String(x), initialTools.pen, [
      { x, y: -40 },
      { x, y: 40 },
    ]),
  );
  const { canvas, marks } = await openEraser(lines);
  const point = syntheticPointer(canvas);
  const original = marks();
  point("pointerdown", -70, 0);
  point("pointermove", 70, 0);
  await expect.poll(marks).toEqual(["-100", "100"]);
  point("pointermove", -70, 0);
  await userEvent.keyboard("{Escape}");
  expect(marks()).toEqual(original);
  point("pointerup", -100, 0);
  await nextFrame();
  expect(marks()).toEqual(original);
  point("pointerdown", -70, 0);
  point("pointerup", 70, 0);
  await expect.poll(marks).toEqual(["-100", "100"]);
});

test("the eraser targets only the selected editable layer even with repeated IDs", async () => {
  const lower = createStroke("second", initialTools.pen, [
    { x: -80, y: 0 },
    { x: 80, y: 0 },
  ]);
  const { target, marks } = await openEraser([first, second], [lower]);
  await target.click();
  expect(marks()).toEqual(["second", "first"]);
  await choose("Layer 2", "Lock");
  await target.click();
  expect(marks()).toEqual(["second", "first"]);
  await button("Hide Layer 2").click();
  await expect.element(target).toHaveAccessibleDescription(/hidden and locked.*Eraser/);
  await target.click();
  expect(marks()).toEqual(["second"]);
  await choose("Layer 2", "Unlock");
  await expect.element(target).toHaveAccessibleDescription(/is hidden\. Show it to edit/);
  await target.click();
  expect(marks()).toEqual(["second"]);
  await button("Show Layer 2").click();
  expect(marks()).toEqual(["second", "first"]);
  await target.click();
  expect(marks()).toEqual(["second"]);
  await button("Layer 1").click();
  await target.click();
  expect(marks()).toEqual([]);
});

test.each([
  [0, 1],
  [1, 1.25],
  [4, 2],
])("after %s zoom steps the cursor stays fixed and contact counts at %sx", async (steps, zoom) => {
  const line = createStroke("line", { ...initialTools.pen, width: 4 }, [
    { x: -50, y: 0 },
    { x: 50, y: 0 },
  ]);
  const { canvas, marks } = await openEraser([line]);
  const pen = syntheticPointer(canvas);
  for (let i = 0; i < steps; i++) await button("Zoom in").click();
  const edge = 8 + 2 * zoom;
  pen("pointerdown", 0, edge + 0.25);
  await expect.poll(() => canvas.querySelector("image")).not.toBeNull();
  const cursor = canvas.querySelector("image");
  expect(cursor?.getBoundingClientRect().width).toBe(20);
  expect(cursor).toHaveStyle({ pointerEvents: "none" });
  const source = await (await fetch("/eraser.svg")).text();
  const icon = new DOMParser().parseFromString(source, "image/svg+xml");
  expect(icon.querySelector("circle")?.getAttribute("r")).toBe(String(eraserRadius));
  expect(marks()).toEqual(["line"]);
  pen("pointerup", 0, edge + 0.25);
  pen("pointerdown", 0, edge);
  await expect.poll(marks).toEqual([]);
  pen("pointerup", 0, edge);
  await expect.poll(() => canvas.querySelector("image")).toBeNull();
  expect(marks()).toEqual([]);
});

test("an erasure cannot survive switching tools, losing the target or deleting its layer", async () => {
  const lower = { ...first, id: "notes" };
  const { canvas, marks } = await openEraser([first, second], [lower]);
  const point = syntheticPointer(canvas);
  async function sweep() {
    point("pointerdown", -40);
    point("pointermove", 40);
    await expect.poll(marks).toEqual(["notes"]);
  }
  const original = marks();
  await sweep();
  await button("Pen").click();
  point("pointerup", 40);
  expect(marks()).toEqual(original);
  await button("Eraser").click();
  await sweep();
  await button("Hide Layer 2").click();
  await button("Show Layer 2").click();
  point("pointerup", 40);
  expect(marks()).toEqual(original);
  await sweep();
  await choose("Layer 2", "Delete");
  await button("Delete layer").click();
  point("pointerup", 40);
  await expect.element(button("Layer 1")).toHaveAttribute("aria-pressed", "true");
  expect(marks()).toEqual(["notes"]);
});

test("a finger erases only with touch enabled, and disabling touch restores a pending erasure", async () => {
  const { canvas, marks, editor } = await openEraser([first]);
  const point = syntheticPointer(canvas);
  const touch = { pointerType: "touch" };
  const toggle = editor.getByRole("switch");
  point("pointerdown", 0, 0, touch);
  point("pointerup", 0, 0, touch);
  await nextFrame();
  expect(marks()).toEqual(["first"]);
  await toggle.click();
  point("pointerdown", 0, 0, touch);
  await expect.poll(marks).toEqual([]);
  await toggle.click();
  point("pointerup", 0, 0, touch);
  expect(marks()).toEqual(["first"]);
  await toggle.click();
  point("pointerdown", 0, 0, touch);
  point("pointerup", 0, 0, touch);
  await expect.poll(marks).toEqual([]);
});
