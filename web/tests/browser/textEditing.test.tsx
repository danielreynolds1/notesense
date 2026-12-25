import { assert, expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { appendLayer, createPage, updateLayer } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { highlight, label } from "../fixtures/mixed";
import { choose } from "./fixtures/layerControls";
import { syntheticPointer } from "./fixtures/pointer";

const button = (name: string) => page.getByRole("button", { name, exact: true });
const box = () => page.getByRole("textbox", { name: "Edit text" });
const canvas = () => page.getByRole("application");
const labels = () => canvas().element().querySelectorAll<HTMLElement>("[data-text-id]");
const labelElement = () => {
  const element = labels()[0];
  assert.isDefined(element);
  return element;
};
const base = appendLayer(createPage("p", "one"), "two");

async function start() {
  await render(<Editor initialPage={base} />);
  await button("Text").click();
  await canvas().click();
  await expect.element(box()).toHaveFocus();
}

test("normal and plain paste edit the same label, preserving supported structure and destination marks", async () => {
  await start();
  const data = new DataTransfer();
  data.setData(
    "text/html",
    '<h2>Examples</h2><ul><li><b>First</b><img src="x" onerror="alert()"></li></ul>',
  );
  data.setData("text/plain", "Examples\nFirst");
  box()
    .element()
    .dispatchEvent(
      new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }),
    );
  await expect.poll(() => box().element().querySelector("ul li strong")?.textContent).toBe("First");
  await button("Done").click();
  expect(labelElement().querySelector("h2")).toHaveTextContent("Examples");
  expect(labelElement().querySelector("img")).toBeNull();
  await labelElementClick();
  await userEvent.keyboard("{Control>}a{/Control}Plain {Control>}i{/Control}");
  const read = vi.spyOn(navigator.clipboard, "readText").mockResolvedValue("Examples\nFirst");
  try {
    await button("Format text").click();
    await button("Paste as plain text").click();
    await expect.poll(() => box().element().querySelectorAll("em").length).toBe(2);
    await button("Done").click();
    expect(labelElement().querySelector("br")).toBeTruthy();
    expect(labelElement().querySelector("h2, strong, ul, img")).toBeNull();
    await button("Undo").click();
    expect(labelElement().querySelector("ul li strong")).toHaveTextContent("First");
  } finally {
    read.mockRestore();
  }
});

test("a tap at negative page coordinates ignores the touch drawing setting and survives zoom", async () => {
  await render(<Editor initialPage={base} />);
  await button("Zoom in").click();
  await button("Text").click();
  const surface = canvas().element();
  const pointer = syntheticPointer(surface);
  pointer("pointerdown", -125, -50, { pointerType: "touch" });
  pointer("pointerup", -125, -50, { pointerType: "touch" });
  await expect.element(box()).toHaveFocus();
  await userEvent.keyboard("Touch{Enter}Label{Escape}");
  await expect.element(canvas()).toHaveFocus();
  const bounds = surface.getBoundingClientRect();
  const rect = labelElement().getBoundingClientRect();
  expect(rect.left).toBeCloseTo(bounds.left + bounds.width / 2 - 125);
  expect(rect.top).toBeCloseTo(bounds.top + bounds.height / 2 - 50);
  expect(rect.width).toBe(300);
  await button("Zoom out").click();
  expect(labelElement().getBoundingClientRect().width).toBe(240);
  expect(labelElement().getBoundingClientRect().left).toBeCloseTo(
    bounds.left + bounds.width / 2 - 100,
  );
  await button("Hide Layer 2").click();
  await choose("Layer 2", "Lock");
  await canvas().click();
  await expect.element(box()).not.toBeInTheDocument();
  await expect.element(button("Layer 2")).toHaveAttribute("aria-pressed", "true");
  await button("Show Layer 2").click();
  await canvas().click();
  await expect.element(box()).not.toBeInTheDocument();
  expect(labels()).toHaveLength(1);
});

test("Text opens the highest box on the edit layer underneath newer ink without promoting it", async () => {
  const mixed = updateLayer(base, "one", (layer) => ({
    ...layer,
    items: [{ ...label, id: "behind" }, label, highlight],
  }));
  const front = updateLayer(mixed, "two", (layer) => ({
    ...layer,
    items: [{ ...highlight, id: "above" }],
  }));
  await render(<Editor initialPage={front} />);
  await button("Layer 1").click();
  await button("Text").click();
  const surface = canvas().element();
  const tap = syntheticPointer(surface);
  tap("pointerdown", 75, 20);
  tap("pointerup", 75, 20);
  await expect.element(box()).toHaveFocus();
  const ids = () =>
    Array.from(
      surface.querySelectorAll<HTMLElement>("[data-stroke-id],[data-text-id],[data-text-editor]"),
      (node) => node.dataset.strokeId ?? node.dataset.textId ?? node.dataset.textEditor,
    );
  expect(ids()).toEqual(["behind", "label", "highlight", "above"]);
  expect(box().element().parentElement?.dataset.textEditor).toBe("label");
  await userEvent.keyboard("{Control>}a{/Control}Replacement");
  await button("Done").click();
  expect(ids()).toEqual(["behind", "label", "highlight", "above"]);
  expect(labels()[1]).toHaveTextContent("Replacement");
  expect(labels()[0]).toHaveTextContent("AnswerFirstLast line");
  await button("Undo").click();
  expect(labels()[1]).toHaveTextContent("AnswerFirstLast line");
});

test("format a retained range by keyboard and pointer, keep changes on Escape and restore a whole session", async () => {
  await start();
  await userEvent.keyboard("Old wording{Enter}Second line");
  await button("Done").click();
  const id = labelElement().dataset.textId;
  await labelElementClick();
  await userEvent.keyboard(
    "{Control>}{Home}{/Control}{Shift>}{ArrowRight>11/}{/Shift}New wording{Shift>}{ArrowLeft>11/}{/Shift}",
  );
  await userEvent.tab();
  await expect.element(button("Bold")).toHaveFocus();
  await expect.element(button("Bold")).toHaveStyle({ outlineStyle: "solid" });
  await userEvent.keyboard("{Enter}");
  await expect.element(button("Bold")).toHaveAttribute("aria-pressed", "true");
  await button("Italic").click();
  await button("Underline").click();
  await page.getByRole("combobox", { name: "Font size" }).selectOptions("24 px");
  await userEvent.keyboard("{Escape}");
  await expect.element(button("Bold")).not.toBeInTheDocument();
  await expect.element(box()).toHaveFocus();
  expect(window.getSelection()?.toString()).toBe("New wording");
  await userEvent.keyboard("{Escape}");
  await expect.element(canvas()).toHaveFocus();
  expect(labelElement().dataset.textId).toBe(id);
  expect(labelElement().querySelector("strong em u")).toHaveTextContent("New wording");
  expect(labelElement().querySelector("p:last-child")).toHaveTextContent("Second line");
  expect(labelElement().querySelector("p:last-child strong")).toBeNull();
  await userEvent.keyboard("{Control>}z{/Control}");
  expect(labelElement().querySelector("strong")).toBeNull();
  expect(labelElement()).toHaveTextContent("Old wordingSecond line");
  await button("Redo").click();
  await labelElementClick();
  expect(box().element().querySelector("strong em u")).toHaveTextContent("New wording");
  await button("Done").click();
  await button("Undo").click();
  expect(labelElement()).toHaveTextContent("Old wordingSecond line");
  await button("Undo").click();
  expect(labels()).toHaveLength(0);
});

async function labelElementClick() {
  await page.elementLocator(labelElement()).click({ position: { x: 10, y: 10 } });
  await expect.element(box()).toHaveFocus();
}

test("text history stays local even after exhaustion and clearing a box is one page step", async () => {
  await render(<Editor initialPage={base} />);
  await button("Pen").click();
  await canvas().click();
  await button("Text").click();
  await canvas().click();
  await expect.element(button("Undo")).toBeDisabled();
  await userEvent.keyboard("Note");
  await expect.element(button("Undo")).toHaveAccessibleDescription(/^Text/);
  await button("Undo").click();
  await expect.element(button("Undo")).toBeDisabled();
  await userEvent.keyboard("{Control>}zz{/Control}");
  expect(canvas().element().querySelector("circle")).not.toBeNull();
  await button("Redo").click();
  await userEvent.keyboard("{Control>}ab{/Control}{Escape}");
  expect(labelElement().querySelector("strong")).toHaveTextContent("Note");
  await button("Undo").click();
  expect(labels()).toHaveLength(0);
  expect(canvas().element().querySelector("circle")).not.toBeNull();
  await canvas().click();
  await userEvent.keyboard("   {Enter} {Escape}");
  expect(labels()).toHaveLength(0);
  await button("Redo").click();
  await labelElementClick();
  await userEvent.keyboard("{Control>}a{/Control}{Backspace}{Escape}");
  expect(labels()).toHaveLength(0);
  await button("Undo").click();
  expect(labelElement().querySelector("strong")).toHaveTextContent("Note");
});
