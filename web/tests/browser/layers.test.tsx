import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { appendLayer, createPage, setLayerLocked } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { newId } from "../../src/ui/newId";

import { choose, rowNames } from "./fixtures/layerControls";
import { markAtCentre, renderMarks } from "./fixtures/marks";

async function openLayers(initialPage = createPage(newId(), newId())) {
  const editor = await render(<Editor initialPage={initialPage} />);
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
  await expect.element(panel.getByRole("status")).toHaveTextContent("Layer 2 selected. Hidden");
  await button("Add layer").click();
  await expect.element(button("Layer 3")).toHaveAttribute("aria-pressed", "true");
  await expect.element(button("Show Layer 2")).toBeVisible();
  await expect.element(button("Hide Layer 1")).toBeVisible();
  expect(rowNames()).toEqual(["Layer 3", "Layer 2", "Layer 1", "Background"]);
  await button("Layer 2").click();
  await expect.element(button("Layer 2")).toHaveAttribute("aria-pressed", "true");
  await expect.element(button("Layer 3")).toHaveAttribute("aria-pressed", "false");
  await expect.element(button("Show Layer 2")).toBeVisible();
  expect(rowNames()[0]).toBe("Layer 3");
});

test("the selected layer reports its name, visibility and lock independently", async () => {
  const initial = appendLayer(createPage("page", "lower"), "upper");
  const { panel, button } = await openLayers(setLayerLocked(initial, "lower", true));
  const status = panel.getByRole("status");
  const locked = button("Layer 1");
  await expect.element(locked).toHaveAccessibleDescription("Locked");
  await expect.element(status).toHaveTextContent("Layer 2 selected");
  await locked.click();
  await expect.element(status).toHaveTextContent("Layer 1 selected. Locked");
  await button("Hide Layer 1").click();
  await expect.element(locked).toHaveAttribute("aria-pressed", "true");
  await expect.element(locked).toHaveAccessibleDescription("Hidden, Locked");
  await expect.element(status).toHaveTextContent("Layer 1 selected. Hidden, Locked");
  await button("Show Layer 1").click();
  await expect.element(locked).toHaveAccessibleDescription("Locked");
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
  await expect.element(button("Actions for Layer 2")).toHaveFocus();
  await userEvent.tab();
  await userEvent.keyboard("{Enter}");
  await expect.element(button("Layer 1")).toHaveAttribute("aria-pressed", "true");
  await userEvent.tab({ shift: true });
  await expect.element(button("Actions for Layer 2")).toHaveFocus();
  await userEvent.tab({ shift: true });
  await userEvent.keyboard("{Enter}");
  await expect.element(button("Hide Layer 2")).toBeVisible();
  await expect.element(panel.getByRole("status")).toHaveTextContent("Layer 1 selected");
});

test("a hidden selection keeps its highlight as focus and hover move", async () => {
  const { panel, button } = await openLayers();
  const row = panel.getByRole("listitem").first();
  const selection = { backgroundColor: "rgb(238, 234, 255)" };
  const outline = { outlineStyle: "solid", outlineWidth: "2px", outlineColor: "rgb(100, 70, 214)" };
  await expect.element(row).toHaveStyle(selection);
  await button("Hide Layer 1").click();
  const name = button("Layer 1");
  const show = button("Show Layer 1");

  await userEvent.tab({ shift: true });
  await expect.element(name).toHaveFocus();
  await expect.element(name).toHaveStyle(outline);
  await userEvent.tab();
  await expect.element(show).toHaveFocus();
  await expect.element(show).toHaveStyle(outline);
  await name.hover();
  await expect.element(row).toHaveStyle({ ...selection, color: "rgb(104, 105, 120)" });
  await expect.element(panel.getByText("Hidden")).toBeVisible();
  await expect.element(name).toHaveAccessibleDescription("Hidden");
});

test("adding a layer scrolls the compact list to the new row without moving the page", async () => {
  const original = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(680, 700);
    const { panel, button } = await openLayers();
    const list = panel.getByRole("list").element();
    const add = button("Add layer");
    for (let i = 0; i < 3; i++) await add.click();
    list.scrollTop = list.scrollHeight;
    expect(list.scrollTop).toBeGreaterThan(0);
    const top = panel.element().getBoundingClientRect().top;

    await add.click();
    const newest = button("Layer 5");
    await expect.element(newest).toHaveAttribute("aria-pressed", "true");
    await expect.poll(() => list.scrollTop).toBe(0);
    expect(newest.element().getBoundingClientRect().bottom).toBeLessThanOrEqual(
      list.getBoundingClientRect().bottom,
    );
    expect(panel.element().getBoundingClientRect().top).toBe(top);
    expect(window.scrollY).toBe(0);
  } finally {
    await page.viewport(original.width, original.height);
  }
});

test("overlapping marks keep their paint order when selection or visibility changes", async () => {
  const editor = await renderMarks();
  const lower = editor.getByTestId("lower");
  const upper = editor.getByTestId("upper");
  await expect.element(lower).toBeVisible();
  await expect.element(upper).toBeVisible();
  const topMark = markAtCentre(lower.element());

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

test("menu moves swap the frontmost mark without moving or selecting the other layer", async () => {
  const editor = await renderMarks();
  await editor.getByRole("button", { name: "Zoom in" }).click();
  const lower = editor.getByTestId("lower").element();
  const upper = editor.getByTestId("upper").element();
  const topMark = markAtCentre(lower);
  const position = upper.getBoundingClientRect().toJSON();
  expect(topMark()).toBe(upper);
  await choose("Layer 2", "Move down");
  expect(topMark()).toBe(lower);
  expect(lower.getBoundingClientRect().toJSON()).toEqual(position);
  await choose("Layer 2", "Move up");
  expect(topMark()).toBe(upper);
  expect(upper.getBoundingClientRect().toJSON()).toEqual(position);
  await expect.element(editor.getByRole("status")).toHaveTextContent("Layer 2 selected");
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
