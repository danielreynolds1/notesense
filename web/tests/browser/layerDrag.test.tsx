import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { appendLayer, moveLayer, renameLayer } from "../../src/model/page";
import { choose, rowNames } from "./fixtures/layerControls";
import { markAtCentre, marksPage, renderMarks } from "./fixtures/marks";

function handle(name: string) {
  return page.getByRole("button", { name: `Drag ${name} to reorder`, exact: true });
}

function row(name: string) {
  return page.getByRole("button", { name, exact: true });
}

async function startDragAbove(source: string, target: string) {
  await userEvent.pointer([
    { target: handle(source), keys: "[MouseLeft>]" },
    { target: row(target), coords: { x: 8, y: 4 } },
  ]);
}

test("dragging D above A previews one gap without changing selection or overlap until release", async () => {
  const bounds = { left: 0, top: 0, right: 20, bottom: 20 };
  const pair = marksPage(bounds, bounds);
  const four = appendLayer(appendLayer(pair, "c"), "b");
  const stack = moveLayer(four, "upper", { targetId: "b", side: "above" });
  const labels = { upper: "A", b: "B", c: "C", lower: "D" };
  const notes = Object.entries(labels).reduce(
    (current, [id, name]) => renameLayer(current, id, name),
    stack,
  );
  const editor = await renderMarks(notes);
  await row("B").click();
  const topMark = markAtCentre(editor.getByTestId("lower").element());
  await startDragAbove("D", "A");
  try {
    expect(rowNames()).toEqual(["A", "B", "C", "D", "Background"]);
    expect(document.querySelectorAll("[data-drop-side]")).toHaveLength(1);
    expect(
      row("A").element().parentElement?.querySelector('[data-drop-side="above"]'),
    ).toBeVisible();
    expect(topMark()).toBe(editor.getByTestId("upper").element());
    await expect.element(row("B")).toHaveAttribute("aria-pressed", "true");
  } finally {
    await userEvent.pointer("[/MouseLeft]");
  }
  expect(rowNames()).toEqual(["D", "A", "B", "C", "Background"]);
  expect(document.querySelector("[data-drop-side]")).toBeNull();
  expect(topMark()).toBe(editor.getByTestId("lower").element());
  await expect.element(row("B")).toHaveAttribute("aria-pressed", "true");
});

test("the last gap above the background gives the same overlap as Move down", async () => {
  const editor = await renderMarks();
  await expect.element(editor.getByTestId("upper")).toBeVisible();
  const topMark = markAtCentre(editor.getByTestId("upper").element());
  await choose("Layer 2", "Move down");
  const order = rowNames();
  const front = topMark();
  await choose("Layer 2", "Move up");
  expect(topMark()).not.toBe(front);
  const last = row("Layer 1");
  const bottom = last.element().getBoundingClientRect().height - 1;
  await userEvent.pointer([
    { target: handle("Layer 2"), keys: "[MouseLeft>]" },
    { target: last, coords: { x: 8, y: bottom } },
  ]);
  try {
    expect(last.element().parentElement?.querySelector('[data-drop-side="below"]')).toBeVisible();
  } finally {
    await userEvent.pointer("[/MouseLeft]");
  }
  expect(rowNames()).toEqual(order);
  expect(topMark()).toBe(front);
  expect(rowNames().at(-1)).toBe("Background");
});

test.each(["Escape", "pointercancel", "lost capture", "outside", "background"])(
  "%s discards the preview and allows another drag",
  async (reason) => {
    const editor = await renderMarks();
    const grip = handle("Layer 1").element();
    let pointerId = -1;
    grip.addEventListener(
      "gotpointercapture",
      (event) => {
        pointerId = (event as PointerEvent).pointerId;
      },
      { once: true },
    );
    await startDragAbove("Layer 1", "Layer 2");
    try {
      expect(grip.hasPointerCapture(pointerId)).toBe(true);
      expect(document.querySelector("[data-drop-side]")).toBeVisible();
      switch (reason) {
        case "Escape":
          await userEvent.keyboard("{Escape}");
          break;
        case "pointercancel":
          grip.dispatchEvent(new PointerEvent("pointercancel", { pointerId, bubbles: true }));
          break;
        case "lost capture":
          grip.releasePointerCapture(pointerId);
          await userEvent.pointer({ target: row("Layer 2"), coords: { x: 16, y: 8 } });
          break;
        case "outside":
          await userEvent.pointer({ target: editor.getByRole("application") });
          break;
        case "background":
          await userEvent.pointer({ target: editor.getByText("Read-only") });
          break;
      }
      await expect.poll(() => document.querySelector("[data-drop-side]")).toBeNull();
    } finally {
      await userEvent.pointer("[/MouseLeft]");
    }
    expect(grip.hasPointerCapture(pointerId)).toBe(false);
    expect(rowNames()).toEqual(["Layer 2", "Layer 1", "Background"]);
    await expect.element(row("Layer 2")).toHaveAttribute("aria-pressed", "true");
    await startDragAbove("Layer 1", "Layer 2");
    await userEvent.pointer("[/MouseLeft]");
    expect(rowNames()).toEqual(["Layer 1", "Layer 2", "Background"]);
  },
);

test("a second pointer cannot move the preview or end the drag", async () => {
  await renderMarks();
  const grip = handle("Layer 1").element();
  await startDragAbove("Layer 1", "Layer 2");
  try {
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "lostpointercapture",
    ]) {
      grip.dispatchEvent(
        new PointerEvent(type, { pointerId: 555, clientX: 0, clientY: 0, bubbles: true }),
      );
    }
    expect(document.querySelector('[data-drop-side="above"]')).toBeVisible();
    expect(rowNames()).toEqual(["Layer 2", "Layer 1", "Background"]);
  } finally {
    await userEvent.pointer("[/MouseLeft]");
  }
  expect(rowNames()).toEqual(["Layer 1", "Layer 2", "Background"]);
});

test("a held drag scrolls the compact list without panning or committing the preview", async () => {
  const original = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(320, 700);
    const editor = await renderMarks();
    const add = editor.getByRole("button", { name: "Add layer" });
    for (let i = 0; i < 8; i++) await add.click();
    const list = editor.getByRole("list");
    const viewport = list.element();
    const order = rowNames();
    const grip = handle("Layer 10");
    await expect.element(grip).toHaveStyle({ touchAction: "none" });
    await expect.element(row("Layer 10")).toHaveStyle({ touchAction: "auto" });
    await userEvent.pointer([
      { target: grip, keys: "[MouseLeft>]" },
      { target: list, coords: { x: 64, y: viewport.clientHeight - 6 } },
    ]);
    try {
      await expect.poll(() => viewport.scrollTop).toBeGreaterThan(100);
      expect(rowNames()).toEqual(order);
      await userEvent.keyboard("{Escape}");
    } finally {
      await userEvent.pointer("[/MouseLeft]");
    }
    expect(rowNames()).toEqual(order);
    await expect.element(editor.getByText("X 0")).toBeVisible();
    await expect.element(editor.getByText("Y 0")).toBeVisible();
    expect(window.scrollY).toBe(0);
  } finally {
    await page.viewport(original.width, original.height);
  }
});
