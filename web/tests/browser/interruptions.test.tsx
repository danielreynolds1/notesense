import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { appendLayer, createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { choose } from "./fixtures/layerControls";
import { nextFrame, syntheticPointer } from "./fixtures/pointer";

const notes = appendLayer(createPage("p", "lower"), "upper");
const button = (name: string) => page.getByRole("button", { name, exact: true });

test.each(["Escape", "pointercancel", "lost capture"])(
  "%s drops a captured mouse stroke and allows the next one",
  async (reason) => {
    const editor = await render(<Editor initialPage={notes} />);
    await button("Pen").click();
    const target = editor.getByRole("application");
    const canvas = target.element();
    let id = -1;
    canvas.addEventListener(
      "gotpointercapture",
      (event) => {
        id = (event as PointerEvent).pointerId;
      },
      { once: true },
    );
    await userEvent.pointer([
      { target, coords: { x: 100, y: 100 }, keys: "[MouseLeft>]" },
      { target, coords: { x: 250, y: 180 } },
    ]);
    try {
      await expect.poll(() => canvas.querySelector("path")).not.toBeNull();
      expect(canvas.hasPointerCapture(id)).toBe(true);
      if (reason === "Escape") await userEvent.keyboard("{Escape}");
      else if (reason === "pointercancel") {
        canvas.dispatchEvent(new PointerEvent("pointercancel", { pointerId: id, bubbles: true }));
      } else {
        canvas.releasePointerCapture(id);
      }
      await userEvent.pointer({ target, coords: { x: 280, y: 180 } });
      await expect.element(target).toBeEmptyDOMElement();
      expect(canvas.hasPointerCapture(id)).toBe(false);
    } finally {
      await userEvent.pointer("[/MouseLeft]");
    }
    await nextFrame();
    expect(canvas).toBeEmptyDOMElement();
    await target.click();
    expect(canvas.querySelectorAll("circle")).toHaveLength(1);
  },
);

const interruptions: Record<string, () => Promise<void>> = {
  tool: async () => {
    await button("Highlighter").click();
    await button("Pen").click();
  },
  visibility: async () => {
    await button("Hide Layer 2").click();
    await button("Show Layer 2").click();
  },
  lock: async () => {
    await choose("Layer 2", "Lock");
    await choose("Layer 2", "Unlock");
  },
  selection: async () => {
    await button("Layer 1").click();
    await button("Layer 2").click();
  },
  addition: () => button("Add layer").click(),
  deletion: async () => {
    await choose("Layer 2", "Delete");
    await button("Delete layer").click();
  },
  blur: async () => {
    window.dispatchEvent(new Event("blur"));
  },
  resize: () => page.viewport(960, 720),
  zoom: () => button("Zoom in").click(),
};

test.each(Object.entries(interruptions))(
  "%s invalidates a draft through late frames and release",
  async (_, interrupt) => {
    const editor = await render(<Editor initialPage={notes} />);
    await button("Pen").click();
    const target = editor.getByRole("application");
    const canvas = target.element();
    const pen = syntheticPointer(canvas);
    const original = { width: window.innerWidth, height: window.innerHeight };
    try {
      pen("pointerdown");
      pen("pointermove", 20, 0);
      await expect.poll(() => canvas.querySelector("path")).not.toBeNull();
      pen("pointermove", 80, 0);
      await interrupt();
      await expect.element(target).toBeEmptyDOMElement();
      expect(canvas.hasPointerCapture(7)).toBe(false);
      pen("pointerup", 160, 20);
      await nextFrame();
      expect(canvas).toBeEmptyDOMElement();
      pen("pointerdown", 20, 0);
      pen("pointerup", 20, 0);
      pen("lostpointercapture");
      await expect.poll(() => canvas.querySelectorAll("circle").length).toBe(1);
      expect(canvas.querySelector("path")).toBeNull();
    } finally {
      if (window.innerWidth !== original.width)
        await page.viewport(original.width, original.height);
    }
  },
);

test("unmount releases the pointer even with a preview waiting to run", async () => {
  const editor = await render(<Editor initialPage={notes} />);
  await button("Pen").click();
  const canvas = editor.getByRole("application").element();
  const pen = syntheticPointer(canvas);
  pen("pointerdown");
  expect(canvas.hasPointerCapture(7)).toBe(true);
  await editor.unmount();
  expect(canvas.hasPointerCapture(7)).toBe(false);
  await nextFrame();
  expect(canvas).toBeEmptyDOMElement();
});
