import { expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { marksPage, renderMarks } from "./fixtures/marks";

test("the row menu can be opened, navigated and dismissed from the keyboard", async () => {
  const editor = await renderMarks();
  const button = editor.getByRole("button", { name: "Actions for Layer 1" });
  const menu = editor.getByRole("menu", { name: "Actions for Layer 1" });
  const lock = menu.getByRole("menuitem", { name: "Lock", exact: true });

  await button.click();
  await expect.element(button).toHaveAttribute("aria-expanded", "true");
  await expect.element(lock).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}{ArrowUp}{Home}{End}");
  await expect.element(lock).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(button).toHaveFocus();
  await expect.element(button).toHaveAttribute("aria-expanded", "false");
  await expect.element(menu).not.toBeInTheDocument();

  await userEvent.keyboard("{Enter}");
  await expect.element(lock).toHaveFocus();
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

  await userEvent.keyboard("{ArrowDown}");
  await expect.element(editor.getByRole("menuitem", { name: "Unlock" })).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(lower).not.toHaveAttribute("aria-describedby");
  await expect.element(upper).toHaveAttribute("aria-pressed", "true");
  await expect.element(actions).toHaveFocus();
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
