import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { createPage, updateLayer } from "../../src/model/page";
import { labelA, sketch, highlightA } from "../fixtures/sketches";
import { Editor } from "../../src/ui/Editor";
import { choose, rowNames } from "./fixtures/layerControls";
import { renderMarks } from "./fixtures/marks";
import { syntheticPointer } from "./fixtures/pointer";

test("page history explains both restrictions, then selects the content layer on explicit retry", async () => {
  await render(<Editor initialPage={createPage("p", "one")} />);
  await button("Add layer").click();
  await button("Pen").click();
  const canvas = page.getByRole("application").element();
  const draw = syntheticPointer(canvas);
  draw("pointerdown");
  draw("pointerup", 50, 10);
  await expect.poll(() => canvas.querySelectorAll("[data-stroke-id]").length).toBe(1);
  await button("Layer 1").click();
  await button("Hide Layer 2").click();
  await choose("Layer 2", "Lock");
  await userEvent.keyboard("{Control>}z{/Control}");
  const announcement = () => document.querySelector("[data-history] [aria-live]");
  expect(announcement()).toBeVisible();
  expect(announcement()?.textContent).toBe("Show and unlock Layer 2 to undo Draw stroke.");
  await expect.element(button("Undo")).toHaveAccessibleDescription(/Show and unlock Layer 2/);
  await button("Show Layer 2").click();
  await expect.element(button("Undo")).toHaveAccessibleDescription(/^Unlock Layer 2/);
  await choose("Layer 2", "Unlock");
  await expect.element(button("Layer 1")).toHaveAttribute("aria-pressed", "true");
  expect(canvas.querySelectorAll("[data-stroke-id]")).toHaveLength(1);
  await button("Undo").click();
  await expect.element(button("Layer 2")).toHaveAttribute("aria-pressed", "true");
  expect(canvas.querySelectorAll("[data-stroke-id]")).toHaveLength(0);
  await button("Layer 1").click();
  await button("Redo").click();
  await expect.element(button("Layer 2")).toHaveAttribute("aria-pressed", "true");
  expect(canvas.querySelectorAll("[data-stroke-id]")).toHaveLength(1);
});

const button = (name: string) => page.getByRole("button", { name, exact: true });
const dialog = () => page.getByRole("dialog", { name: "Delete “Layer 2”?" });

test("a sweep through text previews and commits just the two strokes as one reversible edit", async () => {
  const mixed = updateLayer(createPage("p", "one"), "one", (layer) => ({
    ...layer,
    items: [sketch, labelA, highlightA],
  }));
  await render(<Editor initialPage={mixed} />);
  const canvas = page.getByRole("application").element();
  const order = () =>
    Array.from(
      canvas.querySelectorAll<HTMLElement>("[data-text-id],[data-stroke-id]"),
      (element) => element.dataset.strokeId ?? element.dataset.textId,
    );
  const sweep = syntheticPointer(canvas);
  await button("Eraser").click();
  await expect.poll(order).toEqual(["sketch", "labelA", "underline"]);
  const label = canvas.querySelector("[data-text-id]");
  sweep("pointerdown", -90, -28);
  sweep("pointermove", 3, -1);
  await expect.poll(order).toEqual(["labelA"]);
  sweep("pointerup", 10, 0);
  await expect.poll(order).toEqual(["labelA"]);
  await button("Undo").click();
  expect(order()).toEqual(["sketch", "labelA", "underline"]);
  await expect.element(button("Undo")).toBeDisabled();
  await button("Redo").click();
  expect(order()).toEqual(["labelA"]);
  expect(canvas.querySelector("[data-text-id]")).toBe(label);
});

test("Undo of Add asks before removing, returns focus on Escape and restores current visibility", async () => {
  await render(<Editor initialPage={createPage("p", "one")} />);
  await expect.element(button("Undo")).toBeDisabled();
  await expect.element(button("Redo")).toBeDisabled();
  await button("Add layer").click();
  await button("Hide Layer 2").click();
  await expect.element(button("Undo")).toHaveAccessibleDescription(/Page · Add layer/);
  await button("Undo").click();
  await expect.element(dialog()).toHaveAccessibleDescription(/Redo.*session/);
  await expect.element(button("Cancel")).toHaveFocus();
  await userEvent.keyboard("{Control>}z{/Control}{Escape}");
  await expect.element(button("Undo")).toHaveFocus();
  expect(rowNames()).toEqual(["Layer 2", "Layer 1", "Background"]);
  await userEvent.keyboard("{Enter}");
  await button("Delete layer").click();
  await expect.element(button("Layer 1")).toHaveFocus();
  await expect.element(button("Undo")).toBeDisabled();
  (button("Redo").element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(button("Layer 2")).toHaveAttribute("aria-pressed", "true");
  await expect.element(button("Show Layer 2")).toBeVisible();
  await expect.element(button("Redo")).toBeDisabled();
});

test("recover a deleted layer and retry Redo after unlocking, including a cancelled attempt", async () => {
  const editor = await renderMarks();
  await choose("Layer 2", "Delete");
  await expect.element(dialog()).toHaveAccessibleDescription(/Undo.*session/);
  await button("Delete layer").click();
  await expect.element(editor.getByTestId("upper")).not.toBeInTheDocument();
  await button("Undo").click();
  await expect.element(editor.getByTestId("upper")).toBeVisible();
  await expect.element(button("Layer 1")).toHaveAttribute("aria-pressed", "true");
  await choose("Layer 2", "Lock");
  await userEvent.keyboard("{Control>}y{/Control}");
  await expect.element(dialog()).not.toBeInTheDocument();
  await expect
    .element(button("Redo"))
    .toHaveAccessibleDescription(/Unlock Layer 2 to redo Delete layer/);
  expect(document.querySelector("[data-history] [aria-live]")?.textContent).toContain(
    "Unlock Layer 2",
  );
  await choose("Layer 2", "Unlock");
  await button("Hide Layer 2").click();
  await button("Redo").click();
  await expect.element(dialog()).toBeVisible();
  await expect.element(button("Cancel")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(button("Redo")).toHaveFocus();
  await userEvent.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
  await button("Delete layer").click();
  await expect.element(button("Layer 1")).toHaveFocus();
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.element(button("Show Layer 2")).toBeVisible();
  await button("Show Layer 2").click();
  await expect.element(editor.getByTestId("upper")).toBeVisible();
});

test("Control, Command and keyboard activation respect rename and dialog focus", async () => {
  await renderMarks();
  await choose("Layer 2", "Move down");
  const canvas = page.getByRole("application");
  await canvas.click();
  const moved = ["Layer 1", "Layer 2", "Background"];
  const original = ["Layer 2", "Layer 1", "Background"];
  expect(rowNames()).toEqual(moved);
  for (const modifier of ["Meta", "Control"]) {
    await userEvent.keyboard("{" + modifier + ">}z{/" + modifier + "}");
    expect(rowNames()).toEqual(original);
    await userEvent.keyboard("{" + modifier + ">}{Shift>}z{/Shift}{/" + modifier + "}");
    expect(rowNames()).toEqual(moved);
  }
  await choose("Layer 2", "Rename");
  await userEvent.keyboard("Hello{Control>}z{/Control}");
  await expect.element(page.getByRole("textbox")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  expect(rowNames()).toEqual(moved);
  await choose("Layer 2", "Delete");
  await userEvent.keyboard("{Control>}z{/Control}");
  await expect.element(button("Cancel")).toHaveFocus();
  await button("Cancel").click();
  expect(rowNames()).toEqual(moved);
  await userEvent.keyboard("{Control>}zy{/Control}");
  expect(rowNames()).toEqual(moved);
});
