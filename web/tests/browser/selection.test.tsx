import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { choose } from "./fixtures/layerControls";
import { nextFrame } from "./fixtures/pointer";
import {
  button,
  canvas,
  firstSketch,
  openSketches,
  selected,
  selectSketch,
} from "./fixtures/selection";

test.each(["Rectangle", "Lasso"])(
  "%s previews and chooses only the first sketch on one layer by touch",
  async (shape) => {
    const point = await openSketches();
    await expect.element(page.getByRole("switch", { name: "Draw with touch" })).not.toBeChecked();
    await button(shape).click();
    await expect.element(button(shape)).toHaveAttribute("aria-pressed", "true");
    const touch = { pointerType: "touch" };
    point("pointerdown", -110, -55, touch);
    if (shape === "Lasso") {
      point("pointermove", 35, -55, touch);
      point("pointermove", 35, 30, touch);
    }
    const x = shape === "Lasso" ? -110 : 35;
    point("pointermove", x, 30, touch);
    await expect.poll(selected).toEqual(firstSketch);
    const surface = canvas().element();
    expect(surface.querySelector("[data-enclosure]")).toHaveAttribute(
      "data-enclosure",
      shape.toLowerCase(),
    );
    expect(surface.querySelectorAll("[data-selection-outline]")).toHaveLength(1);
    expect(surface.querySelector("[data-selected-id=arrow]")).toBeNull();
    expect(surface.querySelector("[data-stroke-id=arrow]")).not.toBeNull();
    expect(surface.querySelector("[data-selected-id=above]")).toBeNull();
    point("pointerdown", 80, 0, { pointerId: 9 });
    point("pointermove", 140, 20, { pointerId: 9 });
    point("pointerup", 140, 20, { pointerId: 9 });
    await nextFrame();
    expect(surface.hasPointerCapture(7)).toBe(true);
    expect(selected()).toEqual(firstSketch);
    point("pointerup", x, 30, touch);
    await expect.poll(() => surface.querySelector("[data-enclosure]")).toBeNull();
    expect(selected()).toEqual(firstSketch);
    await expect.element(page.getByText("3 selected")).toBeVisible();
    expect(document.querySelector("[aria-atomic=true]")?.textContent).toBe("3 selected");
    await expect.element(button("Edit")).not.toBeInTheDocument();
    await expect.element(button("Undo")).toBeDisabled();
    await choose("Layer 1", "Move up");
    expect(selected()).toEqual(firstSketch);
    await button("Undo").click();
    expect(selected()).toEqual(firstSketch);
    point("pointerdown", 160, 60);
    point("pointerup", 160, 60);
    await expect.poll(selected).toEqual([]);
    await expect.element(button("Redo")).toBeEnabled();
  },
);

test("Select picks the item painted last at each overlap and enters a single label with Enter or Edit", async () => {
  const point = await openSketches();
  point("pointerdown", -90, -15);
  point("pointerup", -90, -15);
  await expect.poll(selected).toEqual(["arrow"]);
  await expect.element(button("Edit")).not.toBeInTheDocument();
  point("pointerdown", 0, -15);
  point("pointerup", 0, -15);
  await expect.poll(selected).toEqual(["labelA"]);
  await expect.element(page.getByRole("textbox")).not.toBeInTheDocument();
  await expect.element(canvas()).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByRole("textbox")).toHaveFocus();
  expect(selected()).toEqual([]);
  await userEvent.keyboard(" updated{Escape}");
  await expect.element(canvas()).toHaveFocus();
  expect(selected()).toEqual(["labelA"]);
  await button("Edit").click();
  await expect.element(page.getByRole("textbox")).toHaveTextContent("Label A updated");
  await button("Done").click();
  await button("Undo").click();
  expect(selected()).toEqual([]);
  expect(canvas().element().querySelector("[data-text-id=labelA]")).toHaveTextContent("Label A");
});

test("Select explains each protection and never revives a set after target loss", async () => {
  const point = await openSketches();
  await selectSketch(point);
  await button("Hide Layer 1").click();
  expect(selected()).toEqual([]);
  await expect.element(canvas()).toHaveAccessibleDescription(/Layer 1 is hidden.*Show it to edit/);
  await choose("Layer 1", "Lock");
  await expect.element(canvas()).toHaveAccessibleDescription(/hidden and locked.*Show and unlock/);
  await button("Show Layer 1").click();
  await expect
    .element(canvas())
    .toHaveAccessibleDescription(/Layer 1 is locked.*Unlock it to edit/);
  point("pointerdown", -90, 0);
  point("pointerup", -90, 0);
  expect(selected()).toEqual([]);
  await choose("Layer 1", "Unlock");
  expect(selected()).toEqual([]);
  await selectSketch(point);
  await button("Layer 2").click();
  await button("Layer 1").click();
  expect(selected()).toEqual([]);
  await expect.element(button("Undo")).toBeDisabled();
});
