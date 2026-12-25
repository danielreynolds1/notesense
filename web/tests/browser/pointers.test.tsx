import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { choose } from "./fixtures/layerControls";
import { nextFrame, syntheticPointer } from "./fixtures/pointer";

const finger = { pointerType: "touch", pointerId: 1 };
const button = (name: string) => page.getByRole("button", { name, exact: true });

async function openPage() {
  const editor = await render(<Editor initialPage={createPage("p", "notes")} />);
  const target = editor.getByRole("application");
  const touch = editor.getByRole("switch", { name: "Draw with touch" });
  return { target, canvas: target.element(), touch };
}

async function checkView(x: number, y: number) {
  const nav = page.getByRole("navigation");
  await expect.element(nav.getByText("X " + x, { exact: true })).toBeVisible();
  await expect.element(nav.getByText("Y " + y, { exact: true })).toBeVisible();
  await expect.element(nav.getByText("100%")).toBeVisible();
}

test.each(["finger", "stylus"])(
  "resting a hand with the %s first leaves the stylus in control",
  async (first) => {
    const { canvas } = await openPage();
    const point = syntheticPointer(canvas);
    await button("Pen").click();
    if (first === "finger") {
      point("pointerdown", -80, -80, finger);
      point("pointermove", 80, 80, finger);
      expect(canvas.hasPointerCapture(1)).toBe(false);
    }
    point("pointerdown", -100, 0);
    if (first === "stylus") point("pointerdown", -80, -80, finger);
    point("pointermove", 50, 60, finger);
    point("pointerup", 100, 100, finger);
    point("lostpointercapture", 0, 0, finger);
    expect(canvas.hasPointerCapture(7)).toBe(true);
    point("pointermove", 0, 0);
    point("pointerup", 100, 0);
    await expect.poll(() => canvas.querySelector("path")?.getTotalLength()).toBe(200);
    expect(canvas.querySelectorAll("[data-stroke-id]")).toHaveLength(1);
    await checkView(0, 0);
  },
);

test("only the opted-in first finger draws and Pan always accepts a finger", async () => {
  const { canvas, touch } = await openPage();
  const point = syntheticPointer(canvas);
  await button("Highlighter").click();
  point("pointerdown", 0, 0, finger);
  point("pointerup", 120, -30, finger);
  await nextFrame();
  expect(canvas).toBeEmptyDOMElement();
  await checkView(0, 0);
  await touch.click();
  point("pointerdown", -45, 15, finger);
  const other = { ...finger, pointerId: 2, isPrimary: false };
  point("pointerdown", 20, 40, other);
  point("pointermove", 0, 15, finger);
  point("pointermove", 100, 100, other);
  point("pointercancel", 100, 100, other);
  point("pointerup", 100, 100, other);
  point("pointerdown", 50, 50);
  point("pointerup", 80, 80);
  expect(canvas.hasPointerCapture(1)).toBe(true);
  point("pointerup", 45, 15, finger);
  await expect.poll(() => canvas.querySelector("path")?.getTotalLength()).toBe(90);
  point("pointerdown", 0, 20, finger);
  await expect.poll(() => canvas.querySelector("circle")).not.toBeNull();
  await touch.click();
  point("pointerup", 100, 50, finger);
  await checkView(0, 0);
  await button("Pan").click();
  point("pointerdown", 0, 0, finger);
  point("pointerup", 120, -30, finger);
  await checkView(-120, 30);
  expect(canvas.querySelectorAll("[data-stroke-id]")).toHaveLength(1);
});

test("unowned buttons and navigation during a stroke never become deferred input", async () => {
  const { canvas } = await openPage();
  const point = syntheticPointer(canvas);
  await button("Pen").click();
  const wheel = (deltaY: number) =>
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true }));
  for (const options of [
    { button: 2 },
    { pointerType: "mouse", button: 2 },
    { isPrimary: false },
  ]) {
    point("pointerdown", 80, 0, options);
    expect(canvas.hasPointerCapture(7)).toBe(false);
  }
  wheel(-40);
  point("pointerdown");
  point("pointermove", 60, 0);
  wheel(-100);
  await userEvent.keyboard("{ArrowUp}{ArrowRight}[Space>]");
  point("pointerup", 100, 0);
  wheel(-20);
  await userEvent.keyboard("[/Space]");
  await checkView(0, 0);
  expect(canvas.querySelector("path")?.getTotalLength()).toBe(100);
  point("pointerdown", 0, 40, { pointerType: "mouse" });
  point("pointerup", 120, 40, { pointerType: "mouse" });
  await expect.poll(() => canvas.querySelectorAll("path").length).toBe(2);
  await checkView(0, 0);
});

test("temporary mouse panning preserves the brush between strokes, even on a locked layer", async () => {
  const { target, canvas } = await openPage();
  await button("Pen").click();
  await page.getByRole("combobox", { name: "Pen width" }).selectOptions("4 units");
  await target.click();
  await userEvent.keyboard("[Space>]");
  await userEvent.pointer({ target, coords: { x: 120, y: 80 }, keys: "[MouseLeft>]" });
  try {
    await userEvent.keyboard("[/Space]");
    await userEvent.pointer({ target, coords: { x: 180, y: 100 } });
  } finally {
    await userEvent.pointer("[/MouseLeft]");
  }
  await checkView(-60, -20);
  await choose("Layer 1", "Lock");
  await userEvent.pointer([
    { target, coords: { x: 100, y: 50 }, keys: "[MouseMiddle>]" },
    { target, coords: { x: 120, y: 40 } },
    "[/MouseMiddle]",
  ]);
  await checkView(-80, -10);
  await choose("Layer 1", "Unlock");
  await expect.element(button("Pen")).toHaveAttribute("aria-pressed", "true");
  expect(canvas.querySelectorAll("[data-stroke-id]")).toHaveLength(1);
  await target.click();
  const dots = canvas.querySelectorAll("circle");
  expect(Array.from(dots, (dot) => dot.getBoundingClientRect().width)).toEqual([4, 4]);
  await checkView(-80, -10);
});
