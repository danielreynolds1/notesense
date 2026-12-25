import { expect, test } from "vitest";
import { page, userEvent, type Locator } from "vitest/browser";
import { render, type RenderResult } from "vitest-browser-react";
import { createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { marksPage, renderMarks } from "./fixtures/marks";

function openEditor() {
  return render(<Editor initialPage={createPage("page", "first")} />);
}

async function expectCentre(editor: RenderResult, x: number, y: number) {
  const nav = editor.getByRole("navigation");
  await expect.element(nav.getByText(`X ${x}`)).toBeVisible();
  await expect.element(nav.getByText(`Y ${y}`)).toBeVisible();
}

async function drag(target: Locator, dx: number, dy: number) {
  await userEvent.pointer([
    { target, coords: { x: 320, y: 240 }, keys: "[MouseLeft>]" },
    { target, coords: { x: 320 + dx, y: 240 + dy } },
    "[/MouseLeft]",
  ]);
}

test("dragging moves the page and release ends the gesture", async () => {
  const editor = await openEditor();
  const surface = editor.getByRole("application");
  await drag(surface, 160, 80);
  await expectCentre(editor, -160, -80);
  await userEvent.pointer({ target: surface, coords: { x: 40, y: 40 } });
  await expectCentre(editor, -160, -80);
  await expect.element(surface).toHaveFocus();
});

test.each(["pointercancel", "lostpointercapture"])("%s ends the active drag", async (reason) => {
  const editor = await openEditor();
  const surface = editor.getByRole("application");
  const canvas = surface.element();
  let pointerId = -1;
  canvas.addEventListener(
    "gotpointercapture",
    (event) => {
      pointerId = (event as PointerEvent).pointerId;
    },
    { once: true },
  );

  await userEvent.pointer([
    { target: surface, coords: { x: 50, y: 60 }, keys: "[MouseLeft>]" },
    { target: surface, coords: { x: 70, y: 80 } },
  ]);
  try {
    expect(canvas.hasPointerCapture(pointerId)).toBe(true);
    await expectCentre(editor, -20, -20);
    if (reason === "pointercancel") {
      canvas.dispatchEvent(new PointerEvent("pointercancel", { pointerId, bubbles: true }));
    } else {
      canvas.releasePointerCapture(pointerId);
    }
    await userEvent.pointer({ target: surface, coords: { x: 250, y: 240 } });
    await expectCentre(editor, -20, -20);
  } finally {
    await userEvent.pointer("[/MouseLeft]");
  }
  await drag(surface, -50, -20);
  await expectCentre(editor, 30, 0);
});

test("arrow keys move the centre in all directions only with canvas focus", async () => {
  const editor = await openEditor();
  await userEvent.tab();
  await expect.element(editor.getByRole("application")).toHaveFocus();
  await userEvent.keyboard("{ArrowLeft>32/}{ArrowUp>25/}");
  await expectCentre(editor, -2048, -1600);
  await userEvent.keyboard("{ArrowRight}{ArrowDown}");
  await expectCentre(editor, -1984, -1536);
  await userEvent.tab();
  await expect.element(editor.getByRole("button", { name: "Add layer" })).toHaveFocus();
  await userEvent.keyboard("{ArrowUp}{ArrowRight}");
  await expectCentre(editor, -1984, -1536);
});

async function zoomInToDouble(editor: RenderResult) {
  const plus = editor.getByRole("button", { name: "Zoom in" });
  for (let step = 0; step < 4; step++) await plus.click();
  await expect.element(editor.getByText("200%")).toBeVisible();
}

test("controls stay fixed and reset does not reveal a hidden selection", async () => {
  const editor = await openEditor();
  const surface = editor.getByRole("application");
  const reset = editor.getByRole("button", { name: "Reset view" });
  const add = editor.getByRole("button", { name: "Add layer" });
  const original = [reset, add].map((button) => button.element().getBoundingClientRect().toJSON());

  await editor.getByRole("button", { name: "Hide Layer 1" }).click();
  await zoomInToDouble(editor);
  await drag(surface, 160, 80);
  await expectCentre(editor, -80, -40);
  await drag(surface, -320, -160);
  await expectCentre(editor, 80, 40);
  await userEvent.keyboard("{ArrowRight>33/}");
  await expectCentre(editor, 1136, 40);
  await expect.element(surface).toHaveStyle({ backgroundColor: "rgb(255, 255, 255)" });
  await expect.element(surface).toBeEmptyDOMElement();
  expect([reset, add].map((button) => button.element().getBoundingClientRect().toJSON())).toEqual(
    original,
  );

  await reset.click();
  await expectCentre(editor, 0, 0);
  await expect.element(editor.getByText("100%")).toBeVisible();
  await expect.element(editor.getByRole("button", { name: "Show Layer 1" })).toBeVisible();
  await expect
    .element(editor.getByRole("button", { name: "Layer 1" }))
    .toHaveAttribute("aria-pressed", "true");
});

test("fitting an empty page restores the initial view", async () => {
  const editor = await openEditor();
  await drag(editor.getByRole("application"), -100, 50);
  await editor.getByRole("button", { name: "Zoom out" }).click();
  await expect.element(editor.getByText("75%")).toBeVisible();
  await expectCentre(editor, 100, -50);
  await editor.getByRole("button", { name: "Fit visible notes" }).click();
  await expectCentre(editor, 0, 0);
  await expect.element(editor.getByText("100%")).toBeVisible();
});

function centreOffset(item: Locator, surface: Locator) {
  const mark = item.element().getBoundingClientRect();
  const frame = surface.element().getBoundingClientRect();
  return {
    x: mark.left + mark.width / 2 - (frame.left + frame.width / 2),
    y: mark.top + mark.height / 2 - (frame.top + frame.height / 2),
  };
}

test("hidden marks rejoin visible marks after pan, zoom and resize", async () => {
  const editor = await renderMarks();
  const surface = editor.getByRole("application");
  const lower = editor.getByTestId("lower");
  const upper = editor.getByTestId("upper");
  const original = { width: window.innerWidth, height: window.innerHeight };

  await editor.getByRole("button", { name: "Hide Layer 2" }).click();
  await drag(surface, -50, 20);
  await expectCentre(editor, 50, -20);
  await zoomInToDouble(editor);
  const oldWidth = surface.element().clientWidth;
  try {
    await page.viewport(900, 620);
    await expect.poll(() => surface.element().clientWidth).not.toBe(oldWidth);
    await editor.getByRole("button", { name: "Show Layer 2" }).click();
    await expectCentre(editor, 50, -20);
    for (const mark of [lower, upper]) {
      await expect.poll(() => centreOffset(mark, surface)).toEqual({ x: 20, y: 0 });
    }
    const minus = editor.getByRole("button", { name: "Zoom out" });
    for (let step = 0; step < 4; step++) await minus.click();
    for (const mark of [lower, upper]) {
      await expect.poll(() => centreOffset(mark, surface)).toEqual({ x: 10, y: 0 });
    }
  } finally {
    await page.viewport(original.width, original.height);
  }
});

test("fit finds off-screen marks on both sides of the origin and ignores hidden outliers", async () => {
  const notes = marksPage(
    { left: -300, top: -100, right: -270, bottom: -70 },
    { left: 90, top: 190, right: 100, bottom: 200 },
  );
  const editor = await renderMarks({
    ...notes,
    layers: [
      ...notes.layers,
      {
        id: "outlier",
        name: "Far away",
        visible: false,
        items: [{ id: "outlier", bounds: { left: -10000, top: 0, right: -9990, bottom: 10 } }],
      },
    ],
  });
  const surface = editor.getByRole("application");
  await surface.click();
  await userEvent.keyboard("{ArrowRight>20/}");
  await expect.element(surface).toBeEmptyDOMElement();

  await editor.getByRole("button", { name: "Fit visible notes" }).click();
  await expectCentre(editor, -100, 50);
  const frame = surface.element().getBoundingClientRect();
  for (const id of ["upper", "lower"]) {
    const item = editor.getByTestId(id);
    await expect.element(item).toBeVisible();
    const rect = item.element().getBoundingClientRect();
    expect(rect.left).toBeGreaterThan(frame.left);
    expect(rect.right).toBeLessThan(frame.right);
    expect(rect.top).toBeGreaterThan(frame.top);
    expect(rect.bottom).toBeLessThan(frame.bottom);
  }
  await expect.element(editor.getByRole("button", { name: "Show Far away" })).toBeVisible();
  await expect.element(editor.getByTestId("outlier")).not.toBeInTheDocument();
});
