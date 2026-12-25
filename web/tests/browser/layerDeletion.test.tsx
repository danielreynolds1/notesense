import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { actionsFor, choose, command, rowNames } from "./fixtures/layerControls";
import { marksPage, renderMarks } from "./fixtures/marks";

function button(name: string) {
  return page.getByRole("button", { name, exact: true });
}

function dialog(name: string) {
  return page.getByRole("dialog", { name: `Delete “${name}”?`, exact: true });
}

test("the only layer and a locked layer cannot be deleted", async () => {
  await render(<Editor initialPage={createPage("page", "a")} />);
  await actionsFor("Layer 1").click();
  for (const action of ["Move up", "Move down", "Delete"]) {
    await expect.element(command(action)).toBeDisabled();
  }
  await userEvent.keyboard("{Escape}");
  await button("Hide Layer 1").click();
  await actionsFor("Layer 1").click();
  await expect.element(command("Delete")).toBeDisabled();
  await command("Lock").click();
  await button("Add layer").click();
  await actionsFor("Layer 1").click();
  await expect.element(command("Delete")).toBeDisabled();
  await expect.element(command("Move up")).toBeEnabled();
  await command("Unlock").click();
  await actionsFor("Layer 1").click();
  await expect.element(command("Delete")).toBeEnabled();
});

test("empty layers require confirmation and pressing Enter initially cancels", async () => {
  await render(<Editor initialPage={createPage("page", "a")} />);
  await button("Add layer").click();
  await choose("Layer 2", "Delete");
  const prompt = dialog("Layer 2");
  await expect.element(prompt).toBeVisible();
  await expect.element(prompt).toHaveAccessibleDescription(/all its notes/);
  await expect.element(button("Cancel")).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(prompt).not.toBeInTheDocument();
  await expect.element(actionsFor("Layer 2")).toHaveFocus();
  expect(rowNames()).toEqual(["Layer 2", "Layer 1", "Background"]);
});

test("Cancel keeps initial focus even when a long layer name needs scrolling", async () => {
  const name = "Reference".repeat(90);
  await renderMarks();
  await choose("Layer 1", "Rename");
  await page.getByRole("textbox").fill(name);
  await userEvent.keyboard("{Enter}");
  await choose(name, "Delete");
  const title = dialog(name).getByRole("heading").element();
  expect(title.scrollHeight).toBeGreaterThan(title.clientHeight);
  await expect.element(button("Cancel")).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(actionsFor(name)).toHaveFocus();
});

test("Escape and Cancel preserve a hidden layer and its marks and restore the invoking button", async () => {
  const editor = await renderMarks();
  await button("Hide Layer 1").click();
  for (const method of ["Escape", "Cancel"]) {
    await choose("Layer 1", "Delete");
    await expect.element(dialog("Layer 1")).toBeVisible();
    await expect.element(button("Cancel")).toHaveFocus();
    if (method === "Escape") await userEvent.keyboard("{Escape}");
    else await button("Cancel").click();
    await expect.element(dialog("Layer 1")).not.toBeInTheDocument();
    await expect.element(actionsFor("Layer 1")).toHaveFocus();
    await expect.element(button("Layer 2")).toHaveAttribute("aria-pressed", "true");
    await expect.element(button("Show Layer 1")).toBeVisible();
    expect(rowNames()).toEqual(["Layer 2", "Layer 1", "Background"]);
  }
  await button("Show Layer 1").click();
  await expect.element(editor.getByTestId("lower")).toBeVisible();
});

async function confirmDeletion(name: string) {
  await choose(name, "Delete");
  await expect.element(dialog(name)).toBeVisible();
  await button("Delete layer").click();
  await expect.element(dialog(name)).not.toBeInTheDocument();
}

test("removing a middle selection lands on the hidden locked row immediately below", async () => {
  const editor = await renderMarks();
  await button("Add layer").click();
  await choose("Layer 1", "Lock");
  await button("Hide Layer 1").click();
  await button("Layer 2").click();
  await button("Zoom in").click();
  await confirmDeletion("Layer 2");
  expect(rowNames()).toEqual(["Layer 3", "Layer 1", "Background"]);
  await expect.element(button("Layer 1")).toHaveFocus();
  await expect.element(button("Layer 1")).toHaveAttribute("aria-pressed", "true");
  await expect
    .element(editor.getByRole("status"))
    .toHaveTextContent("Layer 1 selected. Hidden, Locked");
  await expect.element(editor.getByText("125%")).toBeVisible();
  await button("Show Layer 1").click();
  await expect.element(editor.getByTestId("lower")).toBeVisible();
  await expect.element(editor.getByTestId("upper")).not.toBeInTheDocument();
});

test("removing the lowest selection focuses the layer above and excludes the removed mark from Fit", async () => {
  const editor = await renderMarks(
    marksPage(
      { left: -1010, top: -10, right: -990, bottom: 10 },
      { left: 90, top: -10, right: 110, bottom: 10 },
    ),
  );
  await button("Fit visible notes").click();
  await expect.element(editor.getByText("X -450")).toBeVisible();
  await expect.element(editor.getByTestId("lower")).toBeVisible();
  await button("Layer 1").click();
  await confirmDeletion("Layer 1");
  await expect.element(button("Layer 2")).toHaveFocus();
  await expect.element(editor.getByRole("status")).toHaveTextContent("Layer 2 selected");
  await expect.element(editor.getByText("X -450")).toBeVisible();
  await expect.element(editor.getByTestId("lower")).not.toBeInTheDocument();
  await button("Fit visible notes").click();
  await expect.element(editor.getByText("X 100")).toBeVisible();
  await expect.element(editor.getByTestId("upper")).toBeVisible();
  await actionsFor("Layer 2").click();
  await expect.element(command("Delete")).toBeDisabled();
});

test("deleting a hidden unselected layer preserves the selection and reuses its name", async () => {
  const editor = await renderMarks();
  await button("Hide Layer 1").click();
  await confirmDeletion("Layer 1");
  expect(rowNames()).toEqual(["Layer 2", "Background"]);
  await expect.element(button("Layer 2")).toHaveFocus();
  await expect.element(button("Layer 2")).toHaveAttribute("aria-pressed", "true");
  await expect.element(editor.getByTestId("upper")).toBeVisible();
  await button("Add layer").click();
  expect(rowNames()).toEqual(["Layer 1", "Layer 2", "Background"]);
  await expect.element(button("Layer 1")).toHaveAttribute("aria-pressed", "true");
  await expect.element(editor.getByTestId("lower")).not.toBeInTheDocument();
});
