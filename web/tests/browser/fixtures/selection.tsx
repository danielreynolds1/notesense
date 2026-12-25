import { expect } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { Editor } from "../../../src/ui/Editor";
import { sketches } from "../../fixtures/sketches";
import { syntheticPointer } from "./pointer";

export const button = (name: string) => page.getByRole("button", { name, exact: true });
export const canvas = () => page.getByRole("application");
export const selected = () =>
  Array.from(canvas().element().querySelectorAll("[data-selected-id]"), (element) =>
    element.getAttribute("data-selected-id"),
  );
export const firstSketch = ["sketch", "underline", "labelA"];

export async function openSketches() {
  await render(<Editor initialPage={sketches} />);
  await button("Layer 1").click();
  await button("Select").click();
  await expect.element(button("Rectangle")).toHaveAttribute("aria-pressed", "true");
  return syntheticPointer(canvas().element());
}

export async function selectSketch(point: ReturnType<typeof syntheticPointer>, zoom = 1) {
  point("pointerdown", -110 * zoom, -55 * zoom);
  point("pointerup", 35 * zoom, 30 * zoom);
  await expect.poll(selected).toEqual(firstSketch);
}
