import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { actionsFor, choose, command, rowNames } from "./fixtures/layerControls";
import { marksPage, renderMarks } from "./fixtures/marks";

test("the row menu can be opened, navigated and dismissed from the keyboard", async () => {
  const editor = await renderMarks();
  const button = editor.getByRole("button", { name: "Actions for Layer 1" });
  const menu = editor.getByRole("menu", { name: "Actions for Layer 1" });

  await button.click();
  await expect.element(button).toHaveAttribute("aria-expanded", "true");
  await expect.element(command("Rename")).toHaveFocus();
  await userEvent.keyboard("{ArrowUp}");
  await expect.element(command("Delete")).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(command("Rename")).toHaveFocus();
  await userEvent.keyboard("{End}{Home}");
  await expect.element(command("Rename")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(button).toHaveFocus();
  await expect.element(button).toHaveAttribute("aria-expanded", "false");
  await expect.element(menu).not.toBeInTheDocument();

  await userEvent.keyboard("{Enter}");
  await expect.element(command("Rename")).toHaveFocus();
  await editor.getByRole("button", { name: "Add layer" }).click();
  await expect.element(menu).not.toBeInTheDocument();
});

test("locking and unlocking an unselected layer never redirects selection", async () => {
  const editor = await renderMarks();
  const actions = editor.getByRole("button", { name: "Actions for Layer 1" });
  const lower = editor.getByRole("button", { name: "Layer 1", exact: true });
  const upper = editor.getByRole("button", { name: "Layer 2", exact: true });
  await actions.click();
  await editor.getByRole("menuitem", { name: "Lock", exact: true }).click();
  await expect.element(actions).toHaveFocus();
  await expect.element(lower).toHaveAccessibleDescription("Locked");
  await expect.element(upper).toHaveAttribute("aria-pressed", "true");

  await userEvent.keyboard("{ArrowDown}{End}");
  await expect.element(editor.getByRole("menuitem", { name: "Unlock" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(lower).not.toHaveAttribute("aria-describedby");
  await expect.element(upper).toHaveAttribute("aria-pressed", "true");
  await expect.element(actions).toHaveFocus();
});

test("keyboard moves skip disabled actions and return focus to the same layer", async () => {
  const editor = await renderMarks();
  const actions = actionsFor("Layer 1");
  actions.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(command("Move down")).toBeDisabled();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(command("Move up")).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(actions).toHaveFocus();
  expect(rowNames()).toEqual(["Layer 1", "Layer 2", "Background"]);
  await userEvent.keyboard(" ");
  await expect.element(command("Move up")).toBeDisabled();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(command("Move down")).toHaveFocus();
  await userEvent.keyboard(" ");
  await expect.element(actions).toHaveFocus();
  expect(rowNames()).toEqual(["Layer 2", "Layer 1", "Background"]);
  await expect.element(editor.getByRole("status")).toHaveTextContent("Layer 2 selected");
});

test("a hidden locked row can move without becoming the selection", async () => {
  const editor = await renderMarks();
  await choose("Layer 1", "Lock");
  await editor.getByRole("button", { name: "Hide Layer 1" }).click();
  await choose("Layer 1", "Move up");
  expect(rowNames()).toEqual(["Layer 1", "Layer 2", "Background"]);
  const lower = editor.getByRole("button", { name: "Layer 1", exact: true });
  await expect.element(lower).toHaveAccessibleDescription("Hidden, Locked");
  await expect.element(lower).toHaveAttribute("aria-pressed", "false");
  await expect.element(editor.getByTestId("lower")).not.toBeInTheDocument();
  await editor.getByRole("button", { name: "Show Layer 1" }).click();
  await expect.element(editor.getByTestId("lower")).toBeVisible();
  await expect.element(lower).toHaveAccessibleDescription("Locked");
});

test("Fit includes a locked mark and unlocking a hidden layer keeps it hidden", async () => {
  const editor = await renderMarks(
    marksPage(
      { left: -10, top: -10, right: 10, bottom: 10 },
      { left: 1990, top: -10, right: 2010, bottom: 10 },
    ),
  );
  const button = (name: string) => editor.getByRole("button", { name, exact: true });
  const mark = editor.getByTestId("upper");
  await expect.element(mark).not.toBeInTheDocument();
  await button("Actions for Layer 2").click();
  await editor.getByRole("menuitem", { name: "Lock", exact: true }).click();
  await button("Fit visible notes").click();
  await expect.element(editor.getByText("X 1000")).toBeVisible();
  await expect.element(mark).toBeVisible();
  await button("Hide Layer 2").click();
  await button("Actions for Layer 2").click();
  await editor.getByRole("menuitem", { name: "Unlock" }).click();
  await expect.element(button("Layer 2")).toHaveAccessibleDescription("Hidden");
  await expect.element(mark).not.toBeInTheDocument();
  await button("Fit visible notes").click();
  await expect.element(editor.getByText("X 0")).toBeVisible();
});

test("Enter renames a locked layer without selecting it and updates every control", async () => {
  const editor = await renderMarks();
  await choose("Layer 1", "Lock");
  await choose("Layer 1", "Rename");
  const input = editor.getByRole("textbox", { name: "Layer name" });
  await expect.element(input).toHaveFocus();
  await expect.element(input).toHaveValue("Layer 1");
  await input.fill("  Test observations  ");
  await userEvent.keyboard("{Enter}");
  await expect.element(input).not.toBeInTheDocument();
  const row = editor.getByRole("button", { name: "Test observations", exact: true });
  await expect.element(row).toHaveAccessibleDescription("Locked");
  await expect.element(row).toHaveAttribute("aria-pressed", "false");
  await expect
    .element(editor.getByRole("button", { name: "Hide Test observations" }))
    .toBeVisible();
  await expect.element(actionsFor("Test observations")).toHaveFocus();
  await expect.element(actionsFor("Layer 1")).not.toBeInTheDocument();
  await expect.element(editor.getByTestId("lower")).toBeVisible();
});

test("invalid names can be corrected and saved without reopening", async () => {
  const editor = await renderMarks();
  await choose("Layer 2", "Rename");
  const input = editor.getByRole("textbox");
  const save = editor.getByRole("button", { name: "Save" });
  for (const [value, error] of [
    ["    ", "Enter a layer name."],
    [" layer 1 ", "A layer already uses this name."],
    ["Background", "Background is reserved."],
  ] as const) {
    await input.fill(value);
    await save.click();
    await expect.element(input).toHaveFocus();
    await expect.element(input).toHaveAccessibleDescription(error);
    await expect.element(input).toHaveAttribute("aria-invalid", "true");
    await expect.element(editor.getByRole("status")).toHaveTextContent("Layer 2 selected");
  }
  await input.fill("Review");
  await save.click();
  await expect.element(actionsFor("Review")).toHaveFocus();
  await expect.element(editor.getByRole("status")).toHaveTextContent("Review selected");
});

test("Escape, Cancel and leaving the field discard the draft", async () => {
  const editor = await renderMarks();
  for (const method of ["escape", "cancel", "blur"]) {
    await choose("Layer 2", "Rename");
    const input = editor.getByRole("textbox");
    await input.fill("Discard me");
    if (method === "escape") await userEvent.keyboard("{Escape}");
    if (method === "cancel") await editor.getByRole("button", { name: "Cancel" }).click();
    if (method === "blur") await editor.getByRole("application").click();
    await expect.element(input).not.toBeInTheDocument();
    await expect.element(actionsFor("Layer 2")).toBeVisible();
    await expect.element(actionsFor("Discard me")).not.toBeInTheDocument();
    if (method !== "blur") await expect.element(actionsFor("Layer 2")).toHaveFocus();
  }
});

test("phone menus fit at either end of the list and stay open until their button scrolls away", async () => {
  const original = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(320, 700);
    const editor = await renderMarks();
    const list = editor.getByRole("list").element();
    const menu = editor.getByRole("menu");
    for (let i = 0; i < 6; i++) await editor.getByRole("button", { name: "Add layer" }).click();

    for (const name of ["Layer 8", "Layer 1"]) {
      await actionsFor(name).click();
      await expect.element(menu).toHaveAccessibleName(`Actions for ${name}`);
      const bounds = menu.element().getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(320);
      expect(bounds.top).toBeGreaterThanOrEqual(0);
      expect(bounds.bottom).toBeLessThanOrEqual(700);
      expect(menu.element().scrollHeight).toBe(menu.element().clientHeight);
      list.scrollTop += name === "Layer 8" ? 8 : -8;
      await userEvent.keyboard("{End}");
      await expect.element(command("Delete")).toHaveFocus();
      list.scrollTop = name === "Layer 8" ? list.scrollHeight : 0;
      await expect.element(menu).not.toBeInTheDocument();
    }
    await expect.element(editor.getByRole("status")).toHaveTextContent("Layer 8 selected");
  } finally {
    await page.viewport(original.width, original.height);
  }
});

test("long names fit the phone layout and a renamed layer frees its number", async () => {
  const original = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(320, 700);
    const editor = await renderMarks();
    const name = "Annotations".repeat(18);
    const list = editor.getByRole("list").element();
    await choose("Layer 2", "Rename");
    const input = editor.getByRole("textbox");
    await input.fill(name);
    expect(input.element().getBoundingClientRect().width).toBeGreaterThan(200);
    const save = editor.getByRole("button", { name: "Save" });
    for (const control of [input, save, editor.getByRole("button", { name: "Cancel" })]) {
      const bounds = control.element().getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(320);
      expect(bounds.bottom).toBeLessThanOrEqual(list.getBoundingClientRect().bottom);
    }
    await save.click();
    await expect.element(actionsFor(name)).toHaveFocus();
    expect(list.scrollWidth).toBe(list.clientWidth);
    expect(document.documentElement.scrollWidth).toBe(320);
    await choose(name, "Rename");
    await expect.element(input).toHaveValue(name);
    await input.fill("Layer 3");
    await userEvent.keyboard("{Enter}");
    await editor.getByRole("button", { name: "Add layer" }).click();
    await expect
      .element(editor.getByRole("button", { name: "Layer 2", exact: true }))
      .toHaveAttribute("aria-pressed", "true");
    await expect.element(actionsFor("Layer 3")).toBeVisible();
  } finally {
    await page.viewport(original.width, original.height);
  }
});
