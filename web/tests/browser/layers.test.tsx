import { expect, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { newId } from "../../src/ui/newId";

import { renderMarks } from "./fixtures/marks";

async function openLayers() {
  const editor = await render(<Editor initialPage={createPage(newId(), newId())} />);
  const panel = editor.getByRole("complementary", { name: "Layers" });
  const button = (name: string) => panel.getByRole("button", { name, exact: true });
  return { panel, button };
}

test("only the note layer offers selection and visibility", async () => {
  const { panel, button } = await openLayers();
  await expect.element(button("Layer 1")).toHaveAttribute("aria-pressed", "true");
  await expect.element(button("Hide Layer 1")).toBeVisible();
  const rows = panel.getByRole("listitem").elements();
  expect(rows).toHaveLength(2);
  expect(rows[1]?.textContent).toMatch(/Background.*Read-only/);
  expect(rows[1]?.querySelector("button, [tabindex]")).toBeNull();
});

test("adding above a hidden layer preserves its position and visibility", async () => {
  const { panel, button } = await openLayers();
  await button("Add layer").click();
  await button("Hide Layer 2").click();
  await expect.element(button("Layer 2")).toHaveAttribute("aria-pressed", "true");
  await expect.element(panel.getByRole("status")).toHaveTextContent("Selected layer is hidden");
  await button("Add layer").click();
  await expect.element(button("Layer 3")).toHaveAttribute("aria-pressed", "true");
  await expect.element(button("Show Layer 2")).toBeVisible();
  await expect.element(button("Hide Layer 1")).toBeVisible();
  const order = () =>
    panel
      .getByRole("listitem")
      .elements()
      .map((row) => row.querySelector("[aria-pressed]")?.getAttribute("aria-label"));
  expect(order()).toEqual(["Layer 3", "Layer 2", "Layer 1", undefined]);
  await button("Layer 2").click();
  await expect.element(button("Layer 2")).toHaveAttribute("aria-pressed", "true");
  await expect.element(button("Layer 3")).toHaveAttribute("aria-pressed", "false");
  await expect.element(button("Show Layer 2")).toBeVisible();
  expect(order()[0]).toBe("Layer 3");
});

test("keyboard focus separates choosing a layer from showing and hiding it", async () => {
  const { panel, button } = await openLayers();
  await button("Add layer").click();
  await userEvent.tab();
  await expect.element(button("Layer 2")).toHaveFocus();
  await userEvent.tab();
  await expect.element(button("Hide Layer 2")).toHaveFocus();
  await userEvent.keyboard(" ");
  await expect.element(button("Show Layer 2")).toHaveFocus();
  await expect.element(button("Layer 2")).toHaveAttribute("aria-pressed", "true");
  await userEvent.tab();
  await userEvent.keyboard("{Enter}");
  await expect.element(button("Layer 1")).toHaveAttribute("aria-pressed", "true");
  await userEvent.tab({ shift: true });
  await userEvent.keyboard("{Enter}");
  await expect.element(button("Hide Layer 2")).toBeVisible();
  await expect.element(panel.getByRole("status")).toHaveTextContent("Layer 1 selected");
});

test("overlapping marks keep their paint order when selection or visibility changes", async () => {
  const editor = await renderMarks();
  const lower = editor.getByTestId("lower");
  const upper = editor.getByTestId("upper");
  await expect.element(lower).toBeVisible();
  await expect.element(upper).toBeVisible();
  const { x, y, width, height } = lower.element().getBoundingClientRect();
  const topMark = () => document.elementFromPoint(x + width / 2, y + height / 2);

  expect(topMark()).toBe(upper.element());
  await editor.getByRole("button", { name: "Layer 1" }).click();
  expect(topMark()).toBe(upper.element());
  await editor.getByRole("button", { name: "Hide Layer 2" }).click();
  await expect.element(upper).not.toBeInTheDocument();
  expect(topMark()).toBe(lower.element());
  await editor.getByRole("button", { name: "Show Layer 2" }).click();
  await expect.element(upper).toBeVisible();
  expect(topMark()).toBe(upper.element());
});

test("the page and new layers work when the browser only exposes getRandomValues", async () => {
  vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
  try {
    const { button } = await openLayers();
    await button("Add layer").click();
    await expect.element(button("Layer 2")).toHaveAttribute("aria-pressed", "true");
    await expect.element(button("Layer 1")).toHaveAttribute("aria-pressed", "false");
  } finally {
    vi.unstubAllGlobals();
  }
});
