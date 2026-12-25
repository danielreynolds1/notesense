import { assert, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { appendLayer, createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { choose } from "./fixtures/layerControls";
import { nextFrame, syntheticPointer } from "./fixtures/pointer";

const button = (name: string) => page.getByRole("button", { name, exact: true });
const editor = () => page.getByRole("textbox", { name: "Edit text" });
const canvas = () => page.getByRole("application");
const labels = () => canvas().element().querySelectorAll<HTMLElement>("[data-text-id]");

async function begin(x = -105, y = -55) {
  await render(<Editor initialPage={appendLayer(createPage("p", "one"), "two")} />);
  await button("Text").click();
  const point = syntheticPointer(canvas().element());
  point("pointerdown", x, y, { pointerType: "touch" });
  point("pointerup", x, y, { pointerType: "touch" });
  await expect.element(editor()).toHaveFocus();
  return point;
}

test("caret keys, dragging a phrase, spaces and deletion stay in text until Escape", async () => {
  await begin();
  await userEvent.keyboard("Longerword{ArrowLeft} {ArrowLeft}{Delete}{ArrowRight}");
  expect(editor().element()).toHaveTextContent("Longerword");
  await userEvent.pointer([
    { target: editor(), coords: { x: 1, y: 11 }, keys: "[MouseLeft>]" },
    { target: editor(), coords: { x: 70, y: 11 } },
    "[/MouseLeft]",
  ]);
  expect(window.getSelection()?.toString().length).toBeGreaterThan(0);
  expect(page.getByTitle("View centre").element().textContent).toContain("X 0");
  expect(page.getByTitle("View centre").element().textContent).toContain("Y 0");
  await userEvent.keyboard("{Escape}{ArrowRight}");
  await expect.element(canvas()).toHaveFocus();
  await expect.element(page.getByText("X 64")).toBeVisible();
  expect(labels()).toHaveLength(1);
});

test.each(["hide", "lock", "switch", "tool", "focus", "blur", "delete"])(
  "finish once before %s and ignore late input and composition",
  async (action) => {
    await begin();
    await userEvent.keyboard("Final");
    const box = editor().element();
    box.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    const node = box.querySelector("p")?.firstChild;
    assert.isDefined(node);
    assert.isNotNull(node);
    node.textContent = "Final provisional";
    box.dispatchEvent(
      new InputEvent("input", {
        data: " provisional",
        bubbles: true,
        isComposing: true,
        inputType: "insertCompositionText",
      }),
    );
    await nextFrame();
    expect(box.textContent).toContain("provisional");
    const composingKey = new KeyboardEvent("keydown", {
      key: "z",
      ctrlKey: true,
      bubbles: true,
      isComposing: true,
      cancelable: true,
    });
    box.dispatchEvent(composingKey);
    expect(composingKey.defaultPrevented).toBe(false);
    switch (action) {
      case "hide":
        await button("Hide Layer 2").click();
        await button("Show Layer 2").click();
        break;
      case "lock":
        await choose("Layer 2", "Lock");
        await choose("Layer 2", "Unlock");
        break;
      case "switch":
        await button("Layer 1").click();
        await button("Layer 2").click();
        await expect.element(button("Layer 2")).toHaveFocus();
        break;
      case "tool":
        await button("Pan").click();
        await expect.element(button("Pan")).toHaveFocus();
        break;
      case "focus":
        (button("Zoom in").element() as HTMLButtonElement).focus();
        await expect.element(button("Zoom in")).toHaveFocus();
        break;
      case "blur":
        (box as HTMLElement).blur();
        break;
      case "delete":
        await choose("Layer 2", "Delete");
        await button("Delete layer").click();
        expect(labels()).toHaveLength(0);
        await button("Undo").click();
        break;
    }
    await expect.element(editor()).not.toBeInTheDocument();
    box.dispatchEvent(new CompositionEvent("compositionend", { data: "wrong", bubbles: true }));
    box.dispatchEvent(new InputEvent("input", { data: "Late", bubbles: true }));
    box.dispatchEvent(new FocusEvent("blur", { bubbles: true }));
    await nextFrame();
    expect(labels()).toHaveLength(1);
    expect(labels()[0]).toHaveTextContent("Final");
    await button("Undo").click();
    expect(labels()).toHaveLength(0);
    await expect.element(button("Undo")).toBeDisabled();
  },
);

test("a heading, long word, numbered list and trailing break keep their layout when clipped and zoomed", async () => {
  const original = [window.innerWidth, window.innerHeight] as const;
  try {
    const point = await begin(225, -100);
    const data = new DataTransfer();
    data.setData(
      "text/html",
      '<h2>Label</h2><ol start="4"><li>' + "longword".repeat(9) + "</li><li>Second</li></ol>",
    );
    editor()
      .element()
      .dispatchEvent(
        new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData: data }),
      );
    await userEvent.keyboard("{Control>}{End}{/Control}{Shift>}{Enter}{/Shift}");
    const height = editor().element().getBoundingClientRect().height;
    expect(height).toBeGreaterThan(120);
    expect(editor().element().querySelector("ol")?.start).toBe(4);
    await button("Done").click();
    const label = labels()[0];
    assert.isDefined(label);
    expect(label.getBoundingClientRect().height).toBeCloseTo(height, 1);
    expect(label.parentElement?.getBoundingClientRect().height).toBeCloseTo(height, 1);
    await button("Zoom in").click();
    expect(label.getBoundingClientRect().height).toBeCloseTo(height * 1.25, 1);
    point("pointerdown", 300, -100);
    point("pointerup", 300, -100);
    await expect.element(editor()).toHaveFocus();
    const active = editor().element();
    expect(active.getBoundingClientRect().height).toBeCloseTo(height * 1.25, 1);
    await page.viewport(681, 700);
    await expect
      .poll(() => active.getBoundingClientRect().left)
      .toBeGreaterThan(canvas().element().getBoundingClientRect().right);
    expect(editor().element()).toBe(active);
    expect(document.querySelectorAll(".ProseMirror")).toHaveLength(1);
    await page.viewport(...original);
    await expect
      .poll(() => active.getBoundingClientRect().left)
      .toBeLessThan(canvas().element().getBoundingClientRect().right);
    await userEvent.keyboard("{Escape}");
    expect(labels()[0]?.getBoundingClientRect().height).toBeCloseTo(height * 1.25, 1);
    expect(document.querySelector(".ProseMirror")).toBeNull();
  } finally {
    await page.viewport(...original);
  }
});

test("at phone width formatting is reachable by touch and keyboard without losing the selection", async () => {
  const original = [window.innerWidth, window.innerHeight] as const;
  try {
    await page.viewport(320, 700);
    await begin();
    await userEvent.keyboard("Phone{Shift>}{ArrowLeft>5/}{/Shift}");
    await userEvent.tab();
    await expect.element(button("Bold")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(button("Bold")).toHaveAttribute("aria-pressed", "true");
    expect(getComputedStyle(button("Bold").element(), "::after").borderBottomWidth).toBe("2px");
    expect(getComputedStyle(button("Italic").element(), "::after").borderBottomWidth).toBe("0px");
    for (const name of [
      "Bold",
      "Italic",
      "Underline",
      "Bulleted list",
      "Numbered list",
      "Paste as plain text",
      "Done",
    ]) {
      const bounds = button(name).element().getBoundingClientRect();
      expect(bounds.left).toBeGreaterThanOrEqual(0);
      expect(bounds.right).toBeLessThanOrEqual(320);
      expect(bounds.bottom).toBeLessThan(700);
    }
    await button("Italic").click();
    await userEvent.keyboard("{Escape}");
    expect(window.getSelection()?.toString()).toBe("Phone");
    expect(document.documentElement.scrollWidth).toBe(320);
    expect(canvas().element().getBoundingClientRect().height).toBeGreaterThan(200);
    await button("Done").click();
    expect(labels()[0]?.querySelector("strong em")).toHaveTextContent("Phone");
  } finally {
    await page.viewport(...original);
  }
});
