import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { expectColour, pixels } from "./fixtures/pixels";
import { syntheticPointer } from "./fixtures/pointer";

test("retracing keeps a uniform tint over legible ink and new highlights blend in order", async () => {
  const editor = await render(<Editor initialPage={createPage("p", "notes")} />);
  const canvas = editor.getByRole("application");
  const pen = syntheticPointer(canvas.element());
  const button = (name: string) => editor.getByRole("button", { name, exact: true });
  await button("Pen").click();
  await editor.getByRole("combobox", { name: "Pen width" }).selectOptions("4 units");
  pen("pointerdown", -140);
  pen("pointerup", 140);
  await button("Add layer").click();
  await button("Highlighter").click();

  pen("pointerdown", -120);
  pen("pointermove", 120);
  pen("pointermove", 0);
  await expect.poll(() => canvas.element().querySelectorAll("path").length).toBe(2);
  const live = await pixels(canvas);
  pen("pointerup", 0);
  const committed = await pixels(canvas);
  for (const sample of [live, committed]) {
    expectColour(sample(-60, 4), [255, 244, 179]);
    expect(sample(60, 4)).toEqual(sample(-60, 4));
    expectColour(sample(60, 0), [101, 90, 36]);
    expect(sample(60, 0)).toEqual(sample(-60, 0));
    expectColour(sample(130, 0), [35, 35, 51]);
  }

  pen("pointerdown", 40);
  pen("pointerup", 120);
  const twice = await pixels(canvas);
  expect(twice(-60, 4)).toEqual(committed(-60, 4));
  expectColour(twice(60, 4), [255, 236, 125]);

  await editor.getByRole("combobox", { name: "Highlighter colour" }).selectOptions("Blue");
  pen("pointerdown", -90);
  pen("pointerup", 90);
  const blended = await pixels(canvas);
  // Blue over one and two yellow strokes respectively, all at 30% opacity.
  expectColour(blended(-60, 4), [195, 220, 201]);
  expectColour(blended(60, 4), [195, 214, 164]);
  expect(blended(110, 4)).toEqual(twice(110, 4));

  await button("Eraser").click();
  pen("pointerdown", 60);
  pen("pointerup", 60);
  const withoutBlue = await pixels(canvas);
  expect(withoutBlue(60, 4)).toEqual(twice(60, 4));
  pen("pointerdown", 60);
  pen("pointerup", 60);
  const restored = await pixels(canvas);
  expect(restored(60, 4)).toEqual(committed(60, 4));
  expect(restored(60, 0)).toEqual(committed(60, 0));
  await button("Hide Layer 2").click();
  const diagram = await pixels(canvas);
  expectColour(diagram(60, 0), [35, 35, 51]);
  expectColour(diagram(60, 4), [255, 255, 255]);
});
