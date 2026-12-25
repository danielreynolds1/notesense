import { assert, expect, test } from "vitest";
import { userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import type { Stroke } from "../../src/model/ink";
import { appendLayer, appendStroke, createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { strokeIn } from "../fixtures/stroke";
import { choose } from "./fixtures/layerControls";
import { syntheticPointer } from "./fixtures/pointer";

test("a mouse tap and a stylus tap make independent round dots at the chosen size", async () => {
  const editor = await render(<Editor initialPage={createPage("p", "layer")} />);
  const canvas = editor.getByRole("application");
  const dots = () => canvas.element().querySelectorAll("circle");
  await editor.getByRole("button", { name: "Pen" }).click();
  await canvas.click();
  await expect.poll(() => dots().length).toBe(1);
  expect(dots()[0]?.getBoundingClientRect().width).toBe(2);
  await editor.getByRole("button", { name: "Highlighter" }).click();
  const pen = syntheticPointer(canvas.element());
  pen("pointerdown", -80, -40, { pressure: 0.01 });
  expect(canvas.element().hasPointerCapture(7)).toBe(true);
  pen("pointerup", -80, -40, { pressure: 0 });
  expect(canvas.element().hasPointerCapture(7)).toBe(false);
  await expect.poll(() => dots().length).toBe(2);
  const highlighter = dots()[1];
  assert.isDefined(highlighter);
  expect(highlighter.getBoundingClientRect().width).toBe(12);
  expect(highlighter.closest("[data-stroke-id]")).toHaveAttribute("opacity", "0.3");
  const ids = Array.from(canvas.element().querySelectorAll("[data-stroke-id]"), (el) =>
    el.getAttribute("data-stroke-id"),
  );
  expect(new Set(ids).size).toBe(2);
  expect(ids.every(Boolean)).toBe(true);
});

test("a fast stylus stroke keeps coalesced samples, corners and the release at the starting zoom", async () => {
  const strokes = new Map<string, Stroke>();
  const editor = await render(
    <Editor
      initialPage={createPage("p", "layer")}
      renderItem={(item) => {
        if (item.kind === "stroke") strokes.set(item.id, item);
        return null;
      }}
    />,
  );
  const canvas = editor.getByRole("application").element();
  const pen = syntheticPointer(canvas);
  await editor.getByRole("button", { name: "Zoom in" }).click();
  await editor.getByRole("button", { name: "Pen" }).click();
  await editor.getByRole("combobox", { name: "Pen width" }).selectOptions("4 units");
  pen("pointerdown", -50, -25, { pressure: 0.1 });
  pen("pointermove", 0, 0, {
    pressure: 1,
    samples: [
      [-25, -25],
      [0, -25],
      [0, 0],
    ],
  });
  pen("pointermove", 25, 25, {
    pressure: 0.3,
    samples: [
      [5, 15],
      [12.5, 22.5],
      [25, 25],
    ],
  });
  pen("pointerup", 37.5, 25);
  await expect.poll(() => strokes.size).toBe(1);
  const [stroke] = strokes.values();
  assert.isDefined(stroke);
  expect(stroke.points).toHaveLength(8);
  expect(stroke.points.slice(0, 3)).toEqual([
    { x: -40, y: -20 },
    { x: -20, y: -20 },
    { x: 0, y: -20 },
  ]);
  expect(stroke.points.at(-1)).toEqual({ x: 30, y: 20 });
  expect(stroke.brush.width).toBe(4);
  expect(stroke.bounds).toEqual({ left: -42, top: -22, right: 32, bottom: 22 });
});

test("missing and empty coalesced events fall back to each move, including fractional positions", async () => {
  const editor = await render(<Editor initialPage={createPage("p", "layer")} />);
  await editor.getByRole("button", { name: "Pen" }).click();
  const canvas = editor.getByRole("application").element();
  const pen = syntheticPointer(canvas);
  pen("pointerdown", 0, 0);
  pen("pointermove", 12.5, 0, { samples: null });
  pen("pointermove", 12.5, 20, { samples: [] });
  pen("pointerup", 32.5, 20);
  await expect.poll(() => canvas.querySelector("path")?.getTotalLength()).toBe(52.5);
});

test("the mouse can finish outside the canvas without panning or committing twice", async () => {
  const editor = await render(<Editor initialPage={createPage("p", "layer")} />);
  await editor.getByRole("button", { name: "Pen" }).click();
  const target = editor.getByRole("application");
  const { height } = target.element().getBoundingClientRect();
  await userEvent.pointer({ target, coords: { x: 50, y: height - 30 }, keys: "[MouseLeft>]" });
  try {
    await userEvent.pointer({ target: editor.getByRole("navigation"), coords: { x: 50, y: 15 } });
  } finally {
    await userEvent.pointer("[/MouseLeft]");
  }
  const path = target.element().querySelector("path");
  assert.isNotNull(path);
  expect(path.getBoundingClientRect().bottom).toBeGreaterThan(
    target.element().getBoundingClientRect().bottom,
  );
  expect(path.getTotalLength()).toBe(45 + editor.getByRole("navigation").element().clientTop);
  expect(target.element().querySelectorAll("path")).toHaveLength(1);
  await expect.element(editor.getByText("Y 0")).toBeVisible();
});

test("the first draft on an empty lower layer follows the stack and commits the same path", async () => {
  const upper = strokeIn("upper", { left: -10, top: -10, right: 10, bottom: 10 });
  const notes = appendStroke(appendLayer(createPage("p", "lower"), "upper"), "upper", upper);
  const editor = await render(<Editor initialPage={notes} />);
  const canvas = editor.getByRole("application").element();
  const pen = syntheticPointer(canvas);
  const button = (name: string) => editor.getByRole("button", { name, exact: true });
  await button("Layer 1").click();
  await button("Pen").click();
  const { x, y, width, height } = canvas.getBoundingClientRect();
  const front = () => document.elementFromPoint(x + width / 2, y + height / 2);
  pen("pointerdown", -70, 0);
  pen("pointermove", 70, 0);
  await expect.poll(() => canvas.querySelector("path")?.getTotalLength()).toBe(140);
  const draft = canvas.querySelector("path");
  assert.isNotNull(draft);
  const shape = draft.outerHTML;
  expect(front()).toBe(canvas.querySelector("circle"));
  await choose("Layer 1", "Move up");
  expect(front()).toBe(draft);
  await choose("Layer 1", "Move down");
  expect(front()).toBe(canvas.querySelector("circle"));
  pen("pointerup", 70, 0);
  await expect.poll(() => draft.isConnected).toBe(false);
  expect(canvas.querySelector("path")?.outerHTML).toBe(shape);
  expect(front()).toBe(canvas.querySelector("circle"));
  await button("Hide Layer 2").click();
  expect(front()).toBe(canvas.querySelector("path"));
  expect(canvas.querySelector("path")?.getTotalLength()).toBe(140);
});

test("one preview per frame retains every sample and the brush chosen at press", async () => {
  const renders: Stroke[] = [];
  const editor = await render(
    <Editor
      initialPage={createPage("p", "layer")}
      renderItem={(item) => {
        if (item.kind === "stroke") renders.push(item);
        return null;
      }}
    />,
  );
  const pen = syntheticPointer(editor.getByRole("application").element());
  await editor.getByRole("button", { name: "Pen" }).click();
  const colour = editor.getByRole("combobox", { name: "Pen colour" });
  const width = editor.getByRole("combobox", { name: "Pen width" });
  await colour.selectOptions("Blue");
  pen("pointerdown");
  for (let x = 1; x <= 50; x++) pen("pointermove", x, 0);
  expect(renders).toHaveLength(0);
  await expect.poll(() => renders.length).toBe(1);
  expect(renders[0]?.points).toHaveLength(51);
  await colour.selectOptions("Red");
  await width.selectOptions("4 units");
  pen("pointermove", 50, 20, { pressure: 1 });
  await expect.poll(() => renders.at(-1)?.points.length).toBe(52);
  const preview = renders.at(-1);
  expect(preview?.brush).toMatchObject({ colour: "#2459da", width: 2 });
  pen("pointerup", 50, 20);
  await expect.poll(() => renders.at(-1)).not.toBe(preview);
  expect(renders.at(-1)).toEqual(preview);
  pen("pointerdown", 0, 10, { pressure: 0.1 });
  pen("pointerup", 100, 10, { pressure: 0.8 });
  await expect.poll(() => renders.at(-1)?.brush.width).toBe(4);
  expect(renders.at(-1)?.brush.colour).toBe("#c83149");
  expect(renders.at(-2)).toEqual(preview);
  await width.selectOptions("8 units");
  expect(renders.at(-1)?.brush.width).toBe(4);
});
