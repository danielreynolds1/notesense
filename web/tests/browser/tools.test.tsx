import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { choose } from "./fixtures/layerControls";
import { syntheticPointer } from "./fixtures/pointer";

test("the keyboard selects tools independently of focus, with separate brush settings", async () => {
  const editor = await render(<Editor initialPage={createPage("page", "first")} />);
  const tools = editor.getByRole("group", { name: "Page tools" });
  const button = (name: string) => tools.getByRole("button", { name, exact: true });
  const setting = (name: string) => tools.getByRole("combobox", { name });
  const touch = tools.getByRole("switch", { name: "Draw with touch" });
  const canvas = editor.getByRole("application");
  await expect.element(button("Pan")).toHaveAttribute("aria-pressed", "true");
  await expect.element(touch).not.toBeChecked();
  await userEvent.tab();
  await userEvent.tab();
  await userEvent.keyboard("{Enter}");
  await expect.element(button("Pen")).toHaveAttribute("aria-pressed", "true");
  await expect.element(button("Pan")).toHaveAttribute("aria-pressed", "false");
  await expect
    .element(canvas)
    .toHaveAccessibleDescription(/Draw with Pen.*touch is off.*Space.*middle mouse/);
  await userEvent.tab();
  await expect.element(button("Highlighter")).toHaveFocus();
  await userEvent.tab();
  await expect.element(button("Eraser")).toHaveFocus();
  await userEvent.tab();
  await expect.element(button("Text")).toHaveFocus();
  await userEvent.tab();
  await expect.element(button("Select")).toHaveFocus();
  await userEvent.tab();
  await expect.element(setting("Pen colour")).toHaveFocus();
  await userEvent.keyboard("blu");
  await userEvent.tab();
  await expect.element(setting("Pen width")).toHaveFocus();
  await userEvent.keyboard("4");
  await userEvent.tab({ shift: true });
  await userEvent.tab({ shift: true });
  await userEvent.tab({ shift: true });
  await userEvent.tab({ shift: true });
  await userEvent.tab({ shift: true });
  await expect.element(button("Highlighter")).toHaveFocus();
  await expect.element(button("Highlighter")).toHaveStyle({ outlineStyle: "solid" });
  await expect.element(button("Pen")).toHaveAttribute("aria-pressed", "true");
  // Focus and the selection marker remain distinguishable even without background colour.
  const marker = (name: string) =>
    getComputedStyle(button(name).element(), "::after").borderBottomWidth;
  expect(marker("Pen")).toBe("2px");
  expect(marker("Highlighter")).toBe("0px");
  await expect.element(setting("Pen colour")).toHaveDisplayValue("Blue");
  await expect.element(setting("Pen width")).toHaveDisplayValue("4 units");
  await userEvent.keyboard(" ");
  await expect.element(button("Highlighter")).toHaveAttribute("aria-pressed", "true");
  expect(marker("Pen")).toBe("0px");
  expect(marker("Highlighter")).toBe("2px");
  await expect.element(setting("Highlighter colour")).toHaveDisplayValue("Yellow");
  await expect.element(setting("Highlighter width")).toHaveDisplayValue("12 units");
  await userEvent.tab();
  await userEvent.tab();
  await userEvent.tab();
  await userEvent.tab();
  await userEvent.tab();
  await userEvent.tab();
  await userEvent.keyboard(" ");
  await expect.element(touch).toBeChecked();
  await expect.element(canvas).toHaveAccessibleDescription(/Highlighter.*touch is on/);
  for (let i = 0; i < 7; i++) await userEvent.tab({ shift: true });
  await userEvent.keyboard("{Enter}");
  await expect.element(setting("Pen colour")).toHaveDisplayValue("Blue");
  await expect.element(setting("Pen width")).toHaveDisplayValue("4 units");
  await userEvent.tab({ shift: true });
  await userEvent.keyboard("{Enter}");
  await expect.element(button("Pan")).toHaveAttribute("aria-pressed", "true");
  await expect.element(canvas).toHaveAccessibleDescription("Drag or use the arrow keys to pan");
  expect(tools.getByRole("combobox").elements()).toHaveLength(0);
});

test("blocked tools explain both restrictions until the selected layer is editable", async () => {
  const editor = await render(<Editor initialPage={createPage("page", "first")} />);
  const button = (name: string) => editor.getByRole("button", { name, exact: true });
  const status = editor.getByRole("status");
  const canvas = editor.getByRole("application");
  const attempt = syntheticPointer(canvas.element());
  await button("Add layer").click();
  await choose("Layer 2", "Rename");
  await editor.getByRole("textbox").fill("Review");
  await userEvent.keyboard("{Enter}");
  await button("Pen").click();
  const original = canvas.element().getBoundingClientRect().toJSON();

  async function blocked(reason: RegExp) {
    await expect.poll(() => status.element().textContent).toMatch(reason);
    expect(status.element().getBoundingClientRect().width).toBeGreaterThan(200);
    await expect.element(canvas).toHaveAccessibleDescription(reason);
    await expect.element(canvas).toHaveStyle({ cursor: "not-allowed" });
    attempt("pointerdown");
    expect(canvas.element().hasPointerCapture(7)).toBe(false);
    attempt("pointerup", 100, 60);
    await expect.element(canvas).toBeEmptyDOMElement();
    await expect.element(button("Review")).toHaveAttribute("aria-pressed", "true");
    await expect.element(editor.getByText("X 0")).toBeVisible();
    expect(canvas.element().getBoundingClientRect().toJSON()).toEqual(original);
  }

  await button("Hide Review").click();
  await blocked(/Review is hidden\.\s*Show it to edit/);
  await choose("Review", "Lock");
  await button("Highlighter").click();
  await blocked(/Review is hidden and locked\.\s*Show and unlock it to edit/);
  await button("Show Review").click();
  await blocked(/Review is locked\.\s*Unlock it to edit/);
  await choose("Review", "Unlock");
  await expect.element(canvas).not.toHaveAccessibleDescription(/locked|hidden/);
  await expect.element(canvas).toHaveStyle({ cursor: "crosshair" });
  await expect.element(button("Highlighter")).toHaveAttribute("aria-pressed", "true");
  attempt("pointerdown");
  attempt("pointerup");
  await expect.poll(() => canvas.element().querySelector("circle")).not.toBeNull();
  await button("Hide Review").click();
  await expect.element(canvas).toBeEmptyDOMElement();
});

test("Select and the touch switch stay separate at toolbar and panel breakpoints", async () => {
  const original = [window.innerWidth, window.innerHeight] as const;
  try {
    const editor = await render(<Editor initialPage={createPage("p", "layer")} />);
    const button = (name: string) => editor.getByRole("button", { name, exact: true });
    const touch = editor.getByRole("switch", { name: "Draw with touch" });
    const canvas = editor.getByRole("application").element();
    for (const width of [320, 520, 521, 680, 681, 740, 741, 1099, 1100]) {
      await page.viewport(width, 700);
      await expect.poll(() => window.innerWidth).toBe(width);
      const box = (name: string) => button(name).element().getBoundingClientRect();
      expect(box("Select").right).toBeLessThan(touch.element().getBoundingClientRect().left);
      const height = canvas.clientHeight;
      expect(height).toBeGreaterThan(200);
      await button("Select").click();
      await expect.element(button("Rectangle")).toHaveAttribute("aria-pressed", "true");
      expect(canvas.clientHeight).toBe(height);
      expect(box("Lasso").right).toBeLessThan(box("Undo").left);
      expect(document.documentElement.scrollWidth).toBe(width);
      await button("Pan").click();
    }
    await expect.element(touch).not.toBeChecked();
  } finally {
    await page.viewport(...original);
  }
});

test("phone controls remain reachable with brush settings and a restricted layer", async () => {
  const original = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(320, 700);
    const editor = await render(<Editor initialPage={createPage("p", "layer")} />);
    const button = (name: string) => editor.getByRole("button", { name, exact: true });
    const touch = editor.getByRole("switch", { name: "Draw with touch" });
    const canvas = editor.getByRole("application");
    await userEvent.tab();
    await expect.element(button("Pan")).toHaveFocus();
    await userEvent.tab();
    await userEvent.keyboard("{Enter}");
    await expect.element(canvas).toHaveAccessibleDescription(/Pen.*touch is off/);
    for (const name of ["Highlighter", "Eraser"]) {
      await userEvent.tab();
      await expect.element(button(name)).toHaveFocus();
      await userEvent.keyboard(" ");
      await expect.element(button(name)).toHaveAttribute("aria-pressed", "true");
    }
    for (let i = 0; i < 3; i++) await userEvent.tab({ shift: true });
    await userEvent.keyboard("{Enter}");
    await expect.element(button("Pan")).toHaveAttribute("aria-pressed", "true");
    await touch.click();
    await button("Highlighter").click();
    await editor.getByRole("combobox", { name: "Highlighter colour" }).selectOptions("Pink");
    await editor.getByRole("combobox", { name: "Highlighter width" }).selectOptions("16 units");
    await expect.element(canvas).toHaveAccessibleDescription(/Highlighter.*touch is on/);
    const point = syntheticPointer(canvas.element());
    point("pointerdown", 0, 0, { pointerType: "touch" });
    point("pointerup", 0, 0, { pointerType: "touch" });
    await expect
      .poll(() => canvas.element().querySelector("circle")?.getBoundingClientRect().width)
      .toBe(16);
    await choose("Layer 1", "Lock");
    await button("Hide Layer 1").click();
    const rect = canvas.element().getBoundingClientRect();
    expect(rect.width).toBe(320);
    expect(rect.height).toBeGreaterThan(200);
    expect(document.documentElement.scrollWidth).toBe(320);
    for (const name of [
      "Pan",
      "Pen",
      "Highlighter",
      "Eraser",
      "Zoom in",
      "Zoom out",
      "Fit visible notes",
      "Reset view",
      "Add layer",
    ]) {
      const { left, right, top, bottom } = button(name).element().getBoundingClientRect();
      expect(Math.min(left, top)).toBeGreaterThanOrEqual(0);
      expect(right).toBeLessThanOrEqual(320);
      expect(bottom).toBeLessThanOrEqual(700);
    }
    await expect.element(editor.getByTitle("View centre")).toBeVisible();
    await button("Pan").click();
    await expect.element(button("Pan")).toHaveAttribute("aria-pressed", "true");
    expect(document.documentElement.scrollWidth).toBe(320);
  } finally {
    await page.viewport(original.width, original.height);
  }
});
