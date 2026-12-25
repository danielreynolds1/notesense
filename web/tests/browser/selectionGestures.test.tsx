import { assert, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { choose } from "./fixtures/layerControls";
import { nextFrame, type syntheticPointer } from "./fixtures/pointer";
import {
  beginHandle,
  button,
  canvas,
  firstSketch,
  openSketches,
  selected,
  selectLabel,
  selectSketch,
} from "./fixtures/selection";

const gestures = ["Rectangle", "Lasso", "Move selection", "Resize text box"] as const;
type Gesture = (typeof gestures)[number];
type Pointer = ReturnType<typeof syntheticPointer>;
const capture = () => canvas().element().hasPointerCapture(7);
function label() {
  const box = canvas().element().querySelector("[data-text-id=labelA]");
  assert.isNotNull(box);
  return box.getBoundingClientRect();
}
function begin(point: Pointer, gesture: Gesture) {
  if (gesture === "Move selection" || gesture === "Resize text box") {
    const drag = beginHandle(point, gesture);
    drag("pointermove", 57, 22);
    return (type: string) => drag(type, 104, 33);
  }
  point("pointerdown", -110, -55);
  point("pointermove", 35, -55);
  point("pointermove", 35, 30);
  if (gesture === "Lasso") point("pointermove", -110, 30);
  return (type: string) => point(type, gesture === "Lasso" ? -110 : 35, 30);
}

test.each(gestures)(
  "%s ignores extra contacts and navigation, discards cancelled frames and recovers",
  async (gesture) => {
    const point = await openSketches();
    if (gesture === "Lasso") await button("Lasso").click();
    await selectLabel(point);
    const initial = label().toJSON();
    const surface = canvas().element();
    for (const reason of ["Escape", "pointercancel", "lostpointercapture", "blur"]) {
      const send = begin(point, gesture);
      expect(capture()).toBe(true);
      point("pointermove", 140, -30, { pointerId: 9, pointerType: "touch" });
      point("pointerup", 140, -30, { pointerId: 9, pointerType: "touch" });
      expect(capture()).toBe(true);
      const wheel = new WheelEvent("wheel", { deltaY: -60, cancelable: true, bubbles: true });
      surface.dispatchEvent(wheel);
      expect(wheel.defaultPrevented).toBe(true);
      // Interrupt both a queued frame and an already painted preview.
      if (reason !== "pointercancel") {
        await expect.poll(() => surface.querySelector("[data-preview]")).not.toBeNull();
        await userEvent.keyboard("{ArrowUp}{ArrowLeft}");
      }
      if (reason === "Escape") await userEvent.keyboard("{Escape}");
      else if (reason === "blur") window.dispatchEvent(new Event("blur"));
      else send(reason);
      expect(capture()).toBe(false);
      send("pointerup");
      await nextFrame();
      await nextFrame();
      expect(label().toJSON()).toEqual(initial);
      expect(surface.querySelector("[data-preview]")).toBeNull();
      expect(surface.querySelector("[data-enclosure]")).toBeNull();
      expect(selected()).toEqual(["labelA"]);
      await expect.element(button("Undo")).toBeDisabled();
      await expect.element(page.getByText("100%")).toBeVisible();
      await expect.element(page.getByText("X 0")).toBeVisible();
      await expect.element(page.getByText("Y 0")).toBeVisible();
    }
    const release = begin(point, gesture);
    release("pointerup");
    if (gesture === "Move selection" || gesture === "Resize text box") {
      await expect.element(button("Undo")).toBeEnabled();
      await button("Undo").click();
      expect(label().toJSON()).toEqual(initial);
    } else await expect.poll(selected).toEqual(firstSketch);
  },
);

test.each(["hide", "lock", "switch", "delete", "tool", "resize"])(
  "a late release after %s cannot edit a restored layer or another selection",
  async (reason) => {
    const point = await openSketches();
    const original = [window.innerWidth, window.innerHeight] as const;
    try {
      for (const gesture of gestures) {
        await button("Select").click();
        await button(gesture === "Lasso" ? "Lasso" : "Rectangle").click();
        await selectLabel(point);
        const initial = label().toJSON();
        const send = begin(point, gesture);
        expect(capture()).toBe(true);
        switch (reason) {
          case "hide":
            await button("Hide Layer 1").click();
            await button("Show Layer 1").click();
            break;
          case "lock":
            await choose("Layer 1", "Lock");
            await choose("Layer 1", "Unlock");
            break;
          case "switch":
            await button("Layer 2").click();
            await button("Layer 1").click();
            break;
          case "delete":
            await choose("Layer 1", "Delete");
            await button("Delete layer").click();
            await button("Undo").click();
            await button("Layer 1").click();
            break;
          case "tool":
            await button("Pen").click();
            await button("Select").click();
            break;
          case "resize":
            await page.viewport(900, 700);
            await expect.poll(capture).toBe(false);
            await page.viewport(...original);
            await expect.poll(() => label().left).toBe(initial.left);
            break;
        }
        expect(capture()).toBe(false);
        send("pointerup");
        await nextFrame();
        expect(label().toJSON()).toEqual(initial);
        expect(selected()).toEqual(reason === "resize" ? ["labelA"] : []);
        await expect.element(button("Undo")).toBeDisabled();
        if (reason === "delete") await expect.element(button("Redo")).toBeEnabled();
      }
      await button("Rectangle").click();
      await selectSketch(point);
    } finally {
      await page.viewport(...original);
    }
  },
);

test("moving back to the press makes no history, and Space and middle button pan between gestures", async () => {
  const point = await openSketches();
  await selectSketch(point);
  const initial = label().toJSON();
  const drag = beginHandle(point, "Move selection");
  drag("pointermove", 75, 10);
  await expect.poll(() => label().left).toBe(initial.left + 75);
  drag("pointerup", 0, 0);
  await expect.poll(() => label().left).toBe(initial.left);
  const mouse = { pointerType: "mouse", button: 1 };
  point("pointerdown", -30, -25, mouse);
  point("pointerup", 10, -25, mouse);
  await expect.element(page.getByText("X -40")).toBeVisible();
  expect(selected()).toEqual(firstSketch);
  await userEvent.keyboard("{Space>}");
  point("pointerdown", 10, -25, { pointerType: "mouse" });
  point("pointerup", -30, -25, { pointerType: "mouse" });
  await userEvent.keyboard("{/Space}");
  await expect.element(page.getByText("X 0")).toBeVisible();
  expect(selected()).toEqual(firstSketch);
  expect(label().toJSON()).toEqual(initial);
  await expect.element(button("Undo")).toBeDisabled();
  await expect.element(button("Select")).toHaveAttribute("aria-pressed", "true");
});
