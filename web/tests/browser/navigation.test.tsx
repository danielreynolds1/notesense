import { expect, test } from "vitest";
import { page, userEvent, type Locator } from "vitest/browser";
import { render, type RenderResult } from "vitest-browser-react";
import { createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { choose } from "./fixtures/layerControls";
import { marksPage, renderMarks } from "./fixtures/marks";
import { strokeIn } from "../fixtures/stroke";

function openEditor() {
  return render(<Editor initialPage={createPage("page", "first")} />);
}

test("compact navigation keeps the canvas description and action names", async () => {
  const editor = await openEditor();
  const hint = "Drag or use the arrow keys to pan";
  const position = editor.getByTitle("View centre");
  const fit = editor.getByRole("button", { name: "Fit visible notes" });
  const reset = editor.getByRole("button", { name: "Reset view" });
  const original = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(741, 700);
    await expect.element(editor.getByText(hint)).toBeVisible();
    const resetBounds = reset.element().getBoundingClientRect().toJSON();
    await editor.getByRole("application").click();
    await userEvent.keyboard("{ArrowLeft>32/}{ArrowUp>25/}");
    await expectCentre(editor, -2048, -1600);
    expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
    expect(reset.element().getBoundingClientRect().toJSON()).toEqual(resetBounds);
    await reset.click();

    await page.viewport(740, 700);
    await expect.element(editor.getByText(hint)).not.toBeVisible();
    await expect.element(editor.getByRole("application")).toHaveAccessibleDescription(hint);

    await page.viewport(521, 700);
    await expect.element(position).toHaveStyle({ flexDirection: "row" });
    await expect.element(fit.getByText("Fit")).toBeVisible();
    await expect.element(reset.getByText("Reset")).toBeVisible();

    await page.viewport(520, 700);
    await expect.element(position).toHaveStyle({ flexDirection: "column" });
    await expect.element(fit.getByText("Fit")).not.toBeVisible();
    await expect.element(reset.getByText("Reset")).not.toBeVisible();
    await expect.element(fit).toBeVisible();
    await expect.element(reset).toBeVisible();
    await expectCentre(editor, 0, 0);
  } finally {
    await page.viewport(original.width, original.height);
  }
});

test("zoom controls lose hover feedback when disabled", async () => {
  const editor = await openEditor();
  const plus = editor.getByRole("button", { name: "Zoom in" });
  const minus = editor.getByRole("button", { name: "Zoom out" });
  await plus.hover();
  const resting = getComputedStyle(minus.element()).backgroundColor;
  const hovered = getComputedStyle(plus.element()).backgroundColor;
  expect(hovered).not.toBe(resting);

  for (let step = 0; step < 9; step++) await plus.click();
  await expect.element(editor.getByText("800%")).toBeVisible();
  await expect.element(plus).toBeDisabled();
  await expect.element(plus).toHaveStyle({ backgroundColor: resting, cursor: "default" });
  await expect.element(minus).toBeEnabled();
  await minus.hover();
  await expect.element(minus).toHaveStyle({ backgroundColor: hovered });
});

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
  await expect.element(surface).toHaveStyle({
    touchAction: "none",
    userSelect: "none",
    cursor: "grab",
  });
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
    await expect.element(surface).toHaveStyle({ cursor: "grabbing" });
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
  const surface = editor.getByRole("application");
  for (const name of ["Pan", "Pen", "Highlighter", "Eraser", "Text", "Select"]) {
    await userEvent.tab();
    await expect.element(editor.getByRole("button", { name, exact: true })).toHaveFocus();
  }
  await userEvent.tab();
  await expect.element(editor.getByRole("switch", { name: "Draw with touch" })).toHaveFocus();
  await userEvent.tab();
  await expect.element(surface).toHaveFocus();
  await expect.element(surface).toHaveStyle({
    outlineStyle: "solid",
    outlineWidth: "2px",
    outlineOffset: "-2px",
    outlineColor: "rgb(100, 70, 214)",
  });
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

test.each(["middle", "space"])(
  "%s drag pans at the starting scale through release",
  async (method) => {
    const editor = await openEditor();
    const target = editor.getByRole("application");
    await zoomInToDouble(editor);
    await target.click();
    const key = method === "middle" ? "MouseMiddle" : "MouseLeft";
    if (method === "space") await userEvent.keyboard("[Space>]");
    await userEvent.pointer({ target, coords: { x: 60, y: 60 }, keys: `[${key}>]` });
    try {
      if (method === "space") await userEvent.keyboard("[/Space]");
      await userEvent.pointer({ target, coords: { x: 220, y: 140 } });
      await expectCentre(editor, -80, -40);
    } finally {
      await userEvent.pointer(`[/${key}]`);
    }
    await userEvent.keyboard("{ArrowRight}");
    await expectCentre(editor, -48, -40);
  },
);

test("leaving the page clears held Space and preserves typing and button activation", async () => {
  const editor = await openEditor();
  const surface = editor.getByRole("application");
  await surface.click();
  await userEvent.keyboard("[Space>]");
  await userEvent.tab();
  await userEvent.keyboard("[/Space]");
  await choose("Layer 1", "Rename");
  await userEvent.keyboard("New page{Enter}");
  await expect.element(editor.getByRole("button", { name: "New page", exact: true })).toBeVisible();
  const add = editor.getByRole("button", { name: "Add layer" }).element();
  (add as HTMLButtonElement).focus();
  await userEvent.keyboard(" ");
  await expect
    .element(editor.getByRole("button", { name: "Layer 1", exact: true }))
    .toHaveAttribute("aria-pressed", "true");
  await expectCentre(editor, 0, 0);
});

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

function wheel(target: Element, options: WheelEventInit = {}) {
  const event = new WheelEvent("wheel", {
    bubbles: true,
    cancelable: true,
    deltaY: -100,
    ...options,
  });
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

test("wheel zoom uses the canvas origin even when the event starts on a mark", async () => {
  const editor = await renderMarks();
  const surface = editor.getByRole("application");
  const lower = editor.getByTestId("lower");
  const upper = editor.getByTestId("upper");
  await expect.element(upper).toBeVisible();
  const { x, y, width, height } = upper.element().getBoundingClientRect();
  // Wheel events have integer client coordinates even when the mark spans a half pixel.
  const point = { clientX: Math.floor(x + width / 2), clientY: Math.floor(y + height / 2) };
  expect(wheel(upper.element(), point)).toBe(true);
  await expectCentre(editor, 12, -4);
  await expect.element(editor.getByText("125%")).toBeVisible();
  for (const mark of [lower, upper]) {
    expect(centreOffset(mark, surface)).toEqual({
      x: 60 + (x + width / 2 - point.clientX) * 0.25,
      y: -20 + (y + height / 2 - point.clientY) * 0.25,
    });
  }
  wheel(surface.element(), { ...point, deltaY: 1, deltaMode: WheelEvent.DOM_DELTA_LINE });
  await expectCentre(editor, 0, 0);
  await expect.element(editor.getByText("100%")).toBeVisible();
});

test("the canvas accumulates small deltas and leaves browser shortcuts and layers alone", async () => {
  const editor = await openEditor();
  const surface = editor.getByRole("application").element();
  expect(wheel(editor.getByRole("list").element())).toBe(false);
  expect(wheel(surface, { ctrlKey: true })).toBe(false);
  expect(wheel(surface, { metaKey: true })).toBe(false);
  expect(wheel(surface, { deltaY: 0, deltaX: 20 })).toBe(false);
  expect(wheel(surface, { deltaY: -20 })).toBe(true);
  await expect.element(editor.getByText("100%")).toBeVisible();
  wheel(surface, { deltaY: -30 });
  await expect.element(editor.getByText("125%")).toBeVisible();
  await editor.unmount();
  expect(wheel(surface)).toBe(false);
  const fresh = await openEditor();
  wheel(fresh.getByRole("application").element(), {
    deltaY: -1,
    deltaMode: WheelEvent.DOM_DELTA_PAGE,
  });
  await expect.element(fresh.getByText("125%")).toBeVisible();
});

test("125% zoom preserves fractional mark bounds and the size of editor controls", async () => {
  const bounds = { left: 1, top: -2, right: 14, bottom: 5 };
  const editor = await renderMarks(marksPage(bounds, bounds));
  const button = (name: string) => editor.getByRole("button", { name });
  const controls = [button("Zoom in"), button("Zoom out"), button("Hide Layer 1")];
  const controlSizes = () =>
    controls.map((control) => {
      const { width, height } = control.element().getBoundingClientRect();
      return { width, height };
    });
  const original = controlSizes();

  await button("Zoom in").click();
  await expect.element(editor.getByText("125%")).toBeVisible();
  const frame = editor.getByRole("application").element().getBoundingClientRect();
  const mark = editor.getByTestId("upper").element().getBoundingClientRect();
  expect(mark.left - (frame.left + frame.width / 2)).toBe(1.25);
  expect(mark.top - (frame.top + frame.height / 2)).toBe(-2.5);
  expect(mark.width).toBe(16.25);
  expect(mark.height).toBe(8.75);
  expect(controlSizes()).toEqual(original);
});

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
        locked: false,
        items: [strokeIn("outlier", { left: -10000, top: 0, right: -9990, bottom: 10 })],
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
