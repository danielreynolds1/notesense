import { assert, expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { choose } from "./fixtures/layerControls";
import { nextFrame } from "./fixtures/pointer";
import {
  beginHandle,
  button,
  canvas,
  firstSketch,
  openSketches,
  selected,
  selectLabel,
  selectSketch,
} from "./fixtures/selection";

function painted() {
  return Array.from(
    canvas().element().querySelectorAll("[data-text-id],[data-stroke-id]"),
    (item) => item.getAttribute("data-text-id") ?? item.getAttribute("data-stroke-id"),
  );
}
function bounds(id: string) {
  const element = canvas()
    .element()
    .querySelector('[data-stroke-id="' + id + '"],[data-text-id="' + id + '"]');
  assert.isNotNull(element);
  return element.getBoundingClientRect();
}
const order = ["sketch", "arrow", "underline", "labelA", "second", "labelB", "above"];
const layout = () => order.map((id) => bounds(id).toJSON());

test("at 200% many samples preview one absolute (40,-15) translation, with every item in place", async () => {
  const point = await openSketches();
  for (let n = 0; n < 4; n++) await button("Zoom in").click();
  await expect.element(page.getByText("200%")).toBeVisible();
  await selectSketch(point, 2);
  await expect.element(button("Resize text box")).not.toBeInTheDocument();
  const before = layout();
  const expected = () => {
    expect(painted()).toEqual(order);
    for (const [i, id] of order.entries()) {
      const rect = bounds(id);
      const moved = firstSketch.includes(id);
      expect(rect.left - before[i].left).toBeCloseTo(moved ? 80 : 0, 2);
      expect(rect.top - before[i].top).toBeCloseTo(moved ? -30 : 0, 2);
      expect(rect.width).toBeCloseTo(before[i].width, 2);
      expect(rect.height).toBeCloseTo(before[i].height, 2);
    }
  };
  point("pointerdown", -64, -42);
  for (let step = 0; step < 12; step++) {
    point("pointermove", -64 + step * 7, -42 - step * 2);
    if (step % 4 === 0) await nextFrame();
  }
  point("pointermove", 16, -72);
  await expect.poll(() => bounds("labelA").left).toBe(before[3].left + 80);
  expected();
  expect(canvas().element().querySelector("[data-preview=move]")).toBeTruthy();
  point("pointerup", 16, -72);
  await expect.element(button("Undo")).toBeEnabled();
  expected();
  expect(selected()).toEqual(firstSketch);
  await expect.element(page.getByText("X 0")).toBeVisible();
  await expect.element(page.getByText("Y 0")).toBeVisible();
  await button("Undo").click();
  expect(layout()).toEqual(before);
  await expect.element(button("Undo")).toBeDisabled();
  await button("Redo").click();
  expected();
});

test("the move grip crosses the viewport edge and back with the same paint order", async () => {
  const point = await openSketches();
  await selectSketch(point);
  const drag = beginHandle(point, "Move selection");
  drag("pointermove", 510, 0);
  await expect.poll(painted).not.toContain("labelA");
  expect(painted()).toContain("arrow");
  drag("pointermove", 75, 0);
  await expect.poll(painted).toEqual(order);
  drag("pointerup", 75, 0);
  await expect.element(button("Undo")).toBeEnabled();
  expect(painted()).toEqual(order);
  expect(selected()).toEqual(firstSketch);
  // The stroke on the higher layer continues to paint through the selection overlay.
  const rect = canvas().element().getBoundingClientRect();
  const top = document.elementFromPoint(
    rect.left + rect.width / 2 - 90,
    rect.top + rect.height / 2,
  );
  expect(top?.getAttribute("data-stroke-id")).toBe("above");
});

test("width handles stay screen sized and resizing wraps from the same corner, with one step per drag", async () => {
  const point = await openSketches();
  await selectLabel(point);
  const original = bounds("labelA");
  const handleSize = () =>
    ["Resize text box", "Move selection"].map((name) => {
      const rect = button(name).element().getBoundingClientRect();
      return [rect.width, rect.height];
    });
  const size = handleSize();
  await button("Zoom in").click();
  expect(handleSize()).toEqual(size);
  await button("Zoom out").click();
  const resize = beginHandle(point, "Resize text box");
  for (const delta of [-5, 3, 14, -10, -150]) {
    resize("pointermove", delta, 51);
    await nextFrame();
  }
  await expect.poll(() => bounds("labelA").width).toBe(48);
  resize("pointerup", -160, 51);
  await expect.element(button("Undo")).toBeEnabled();
  const narrow = bounds("labelA");
  expect(narrow.x).toBe(original.x);
  expect(narrow.y).toBe(original.y);
  expect(narrow.height).toBeGreaterThan(original.height);
  const clamped = beginHandle(point, "Resize text box");
  clamped("pointerup", -10, 0);
  await nextFrame();
  expect(bounds("labelA").width).toBe(48);
  const wider = beginHandle(point, "Resize text box");
  wider("pointerup", 112, -30);
  await expect.poll(() => bounds("labelA").width).toBe(160);
  expect(bounds("labelA").height).toBe(original.height);
  expect(bounds("labelA").x).toBe(original.x);
  await button("Undo").click();
  expect(bounds("labelA").toJSON()).toEqual(narrow.toJSON());
  await button("Undo").click();
  expect(bounds("labelA").toJSON()).toEqual(original.toJSON());
  await expect.element(button("Undo")).toBeDisabled();
});

test("a wide character fits the edited, resized and restored selection at the minimum width", async () => {
  const point = await openSketches();
  await selectLabel(point);
  const narrow = beginHandle(point, "Resize text box");
  narrow("pointerup", -100);
  await expect.poll(() => bounds("labelA").width).toBe(48);
  await button("Edit").click();
  await userEvent.keyboard("{Control>}a{/Control}W{Control>}a{/Control}");
  await button("Format text").click();
  await page.getByRole("combobox", { name: "Font size" }).selectOptions("96 px");
  const editor = page.getByRole("textbox", { name: "Edit text" }).element();
  const letter = editor.querySelector("span");
  assert.isNotNull(letter);
  const width = letter.getBoundingClientRect().width;
  expect(width).toBeGreaterThan(48);
  expect(editor.getBoundingClientRect().width).toBeCloseTo(width, 1);
  await button("Done").click();
  const checkWidth = () => {
    const box = bounds("labelA");
    const highlight = canvas().element().querySelector("[data-selected-id=labelA]");
    expect(box.width).toBeCloseTo(width, 1);
    expect(highlight?.getBoundingClientRect().width).toBeCloseTo(width, 1);
  };
  checkWidth();
  const resize = beginHandle(point, "Resize text box");
  resize("pointerup", -100);
  await nextFrame();
  checkWidth();
  await button("Undo").click();
  expect(bounds("labelA").width).toBe(48);
  await button("Redo").click();
  expect(bounds("labelA").width).toBeCloseTo(width, 1);
});

test("resize a label then move the sketch and undo position and reflow separately", async () => {
  const point = await openSketches();
  const before = layout();
  await selectLabel(point);
  const resize = beginHandle(point, "Resize text box");
  resize("pointerup", -22);
  await expect.poll(() => bounds("labelA").width).toBe(48);
  const narrow = layout();
  await selectSketch(point);
  const drag = beginHandle(point, "Move selection");
  drag("pointerup", 24, -15);
  await expect.poll(() => bounds("sketch").left).toBe(before[0].left + 24);
  expect(bounds("labelA").width).toBe(48);
  await button("Undo").click();
  expect(layout()).toEqual(narrow);
  await button("Undo").click();
  expect(layout()).toEqual(before);
});

test("Delete and the selection button remove just the set and leave fields in charge of their keys", async () => {
  const point = await openSketches();
  for (const method of ["key", "button"]) {
    await selectSketch(point);
    await expect.element(canvas()).toHaveFocus();
    if (method === "key") await userEvent.keyboard("{Delete}");
    else await button("Delete selection").click();
    await expect.poll(painted).toEqual(["arrow", "second", "labelB", "above"]);
    expect(selected()).toEqual([]);
    await button("Undo").click();
    expect(painted()).toEqual(order);
    await expect.element(button("Undo")).toBeDisabled();
  }
  await selectSketch(point);
  await choose("Layer 1", "Rename");
  await userEvent.keyboard("{Delete}{Escape}");
  expect(painted()).toEqual(order);
  expect(selected()).toEqual(firstSketch);
  await selectLabel(point);
  await userEvent.keyboard("{Enter}{Control>}{Home}{/Control}{Delete}{Escape}");
  expect(painted()).toEqual(order);
  expect(canvas().element().querySelector("[data-text-id=labelA]")).toHaveTextContent("abel A");
});

test("focused handles accept arrow adjustments without panning", async () => {
  const point = await openSketches();
  await selectLabel(point);
  const initial = bounds("labelA");
  (button("Move selection").element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Shift>}{ArrowRight}{/Shift}");
  expect(bounds("labelA").x).toBe(initial.x + 10);
  (button("Resize text box").element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{ArrowLeft}");
  expect(bounds("labelA").width).toBe(initial.width - 1);
  await expect.element(page.getByText("X 0")).toBeVisible();
});
