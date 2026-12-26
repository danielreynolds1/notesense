import { assert, expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { initialTools } from "../../src/editor/tools";
import { createPage } from "../../src/model/page";
import { createViewport } from "../../src/model/viewport";
import { PageViewport } from "../../src/ui/viewport/PageViewport";
import { Editor } from "../../src/ui/Editor";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { memory, saved } from "../fixtures/library";

test("a blank session opens at the origin without a storage service", async () => {
  const editor = await render(<Editor initialPage={createPage("page", "first")} />);
  const canvas = editor.getByRole("application", { name: "Page canvas" });
  await expect.element(canvas).toBeVisible();
  await expect.element(canvas).toHaveStyle({ backgroundColor: "rgb(255, 255, 255)" });
  await expect.element(canvas).toBeEmptyDOMElement();
  const nav = editor.getByRole("navigation", { name: "Page navigation" });
  await expect.element(nav.getByText("X 0")).toBeVisible();
  await expect.element(nav.getByText("Y 0")).toBeVisible();
  await expect.element(nav.getByText("100%")).toBeVisible();
});

test("action icons inherit their button colour and leave the accessible name intact", async () => {
  const editor = await render(<Editor initialPage={createPage("page", "first")} />);
  for (const name of [
    "Add layer",
    "Hide Layer 1",
    "Zoom out",
    "Zoom in",
    "Fit visible notes",
    "Reset view",
  ]) {
    const button = editor.getByRole("button", { name, exact: true }).element();
    const icon = button.querySelector("svg");
    assert.isNotNull(icon);
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(getComputedStyle(icon).stroke).toBe(getComputedStyle(button).color);
  }
});

test("navigation and layers share action labels and square icon targets", async () => {
  const editor = await render(<Editor initialPage={createPage("page", "first")} />);
  const button = (name: string) => editor.getByRole("button", { name, exact: true });
  await editor.getByRole("application").hover();
  await expect.element(button("Add layer")).toHaveStyle({ backgroundColor: "rgb(100, 70, 214)" });

  for (const name of ["Add layer", "Fit visible notes", "Reset view"]) {
    await expect.element(button(name)).toHaveStyle({
      fontSize: "14px",
      fontWeight: "500",
      columnGap: "6px",
    });
  }
  for (const name of ["Zoom in", "Zoom out", "Hide Layer 1"]) {
    await expect.element(button(name)).toHaveStyle({
      width: "36px",
      height: "36px",
      borderRadius: "8px",
    });
  }
});

test("secondary text is consistent and smaller than the layer name", async () => {
  const editor = await render(<Editor initialPage={createPage("page", "first")} />);
  await editor.getByRole("button", { name: "Hide Layer 1" }).click();
  const name = editor.getByRole("button", { name: "Layer 1", exact: true }).element();
  const nameSize = parseFloat(getComputedStyle(name).fontSize);
  for (const label of ["Temporary page", "Hidden", "Read-only"]) {
    const text = editor.getByText(label, { exact: true });
    await expect.element(text).toBeVisible();
    await expect.element(text).toHaveStyle({ fontSize: "12px", fontWeight: "400" });
    expect(parseFloat(getComputedStyle(text.element()).fontSize)).toBeLessThan(nameSize);
  }
});

test("the viewport measures only the page and disconnects on unmount", async () => {
  const input = vi.fn();
  const disconnect = vi.spyOn(ResizeObserver.prototype, "disconnect");
  try {
    const pane = (height: number) => (
      <div
        style={{
          display: "grid",
          gridTemplateAreas: '"header" "canvas" "nav"',
          gridTemplateRows: "60px 1fr 40px",
          width: 820,
          height,
        }}
      >
        <header style={{ gridArea: "header", height: 60 }} />
        <PageViewport
          view={createViewport()}
          layers={[]}
          tools={initialTools}
          target={undefined}
          activeEdit={null}
          onInput={input}
        />
        <nav style={{ gridArea: "nav", height: 40 }} />
      </div>
    );
    const surface = await render(pane(440));
    await expect
      .poll(() => input.mock.lastCall?.[0])
      .toEqual({
        type: "view/resize",
        size: { width: 820, height: 340 },
      });
    await surface.rerender(pane(540));
    await expect
      .poll(() => input.mock.lastCall?.[0])
      .toEqual({
        type: "view/resize",
        size: { width: 820, height: 440 },
      });
    disconnect.mockClear();
    await surface.unmount();
    expect(disconnect).toHaveBeenCalled();
  } finally {
    disconnect.mockRestore();
  }
});

test("the header hides only the session icon at 375px", async () => {
  const editor = await render(<Editor initialPage={createPage("page", "first")} />);
  const session = editor.getByText("Temporary page");
  const iconWidth = () => session.element().querySelector("svg")?.getBoundingClientRect().width;
  const original = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(376, 700);
    await expect.poll(iconWidth).toBeGreaterThan(0);
    expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
    await page.viewport(375, 700);
    await expect.poll(iconWidth).toBe(0);
    expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
    await expect.element(session).toBeVisible();
    await expect.element(editor.getByRole("heading", { name: "Untitled page" })).toBeVisible();
  } finally {
    await page.viewport(original.width, original.height);
  }
});

test("the layer panel sits beside wide pages and below narrow ones", async () => {
  const editor = await render(<Editor initialPage={createPage("page", "first")} />);
  const canvas = editor.getByRole("application").element();
  const navigation = editor.getByRole("navigation").element();
  const panel = editor.getByRole("complementary").element();
  const desktopWidth = window.innerWidth;
  const desktopHeight = window.innerHeight;
  expect(canvas.getBoundingClientRect().right).toBeLessThanOrEqual(
    panel.getBoundingClientRect().left,
  );
  try {
    await page.viewport(681, 700);
    await expect.poll(() => panel.getBoundingClientRect().right).toBe(681);
    expect(canvas.getBoundingClientRect().right).toBe(panel.getBoundingClientRect().left);
    expect(canvas.getBoundingClientRect().top).toBe(panel.getBoundingClientRect().top);

    await page.viewport(680, 700);
    await expect.poll(() => panel.getBoundingClientRect().width).toBe(680);
    expect(canvas.getBoundingClientRect().bottom).toBe(navigation.getBoundingClientRect().top);
    expect(navigation.getBoundingClientRect().bottom).toBe(panel.getBoundingClientRect().top);

    await page.viewport(320, 700);
    await expect.poll(() => canvas.getBoundingClientRect().width).toBe(320);
    expect(canvas.getBoundingClientRect().height).toBeGreaterThan(200);
    expect(canvas.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      panel.getBoundingClientRect().top,
    );
    const title = editor.getByRole("heading", { name: "Untitled page" }).element();
    expect(title.getBoundingClientRect().height).toBeLessThanOrEqual(24);
    expect(
      editor.getByText("Temporary page").element().getBoundingClientRect().height,
    ).toBeLessThanOrEqual(24);
    expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
    await expect.element(editor.getByRole("button", { name: "Add layer" })).toBeVisible();
  } finally {
    await page.viewport(desktopWidth, desktopHeight);
  }
});

test("keyboard page search owns shortcuts and returns focus to the title or chosen canvas", async () => {
  const { library } = memory(
    saved(createPage("a", "one"), "Bearing vibration", 2),
    saved(createPage("b", "two"), "Thermal survey"),
  );
  onTestFinished(() => library.close());
  const ui = await render(<LibraryEditor library={library} />);
  const title = ui.getByRole("button", { name: "Pages, Bearing vibration" });
  await ui.getByRole("button", { name: "Add layer" }).click();
  (title.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const search = ui.getByRole("searchbox");
  await expect.element(search).toHaveFocus();
  await userEvent.keyboard("random{Control>}z{/Control}");
  expect(library.active?.state.page.layers).toHaveLength(2);
  await search.fill("query");
  await userEvent.keyboard("{Escape}");
  await expect.element(title).toHaveFocus();
  await expect.element(title).toHaveAttribute("aria-expanded", "false");
  await userEvent.keyboard("{Enter}eRM{Enter}");
  await expect.element(ui.getByRole("application")).toHaveFocus();
  expect(library.active?.id).toBe("b");
});

test("the searchable title and live warning stay reachable by touch at each header and panel breakpoint", async () => {
  const longTitle = "Thermal survey " + "longtitle".repeat(24);
  const { library, store } = memory(
    saved(createPage("a", "one"), "Bearing vibration", 2),
    saved(createPage("b", "two"), longTitle),
  );
  onTestFinished(() => library.close());
  const ui = await render(<LibraryEditor library={library} />);
  store.save.mockRejectedValueOnce(new Error("Full"));
  await ui.getByRole("button", { name: "Add layer" }).click();
  await library.open("b");
  const title = ui.getByRole("button", { name: "Pages, " + longTitle });
  const status = ui.getByRole("button", { name: "Save details, Saved locally, 1 unsaved" });
  await expect.element(status).toBeVisible();
  const canvas = ui.getByRole("application").element();
  const panel = ui.getByRole("complementary").element();
  const original = { width: window.innerWidth, height: window.innerHeight };
  try {
    for (const width of [681, 680, 376, 375, 320]) {
      await page.viewport(width, 700);
      await expect.poll(() => document.documentElement.scrollWidth).toBe(width);
      expect(canvas.getBoundingClientRect().height).toBeGreaterThan(200);
      expect(panel.getBoundingClientRect().width === width).toBe(width <= 680);
      const icon = status.element().querySelector("svg")!;
      expect(icon.getBoundingClientRect().width === 0).toBe(width <= 375);
      expect(title.element().getAttribute("title")).toBe(longTitle);
      expect(title.element().getBoundingClientRect().right).toBeLessThanOrEqual(
        status.element().getBoundingClientRect().left,
      );
      expect(status.element().getBoundingClientRect().right).toBeLessThanOrEqual(width);
      expect(
        status.element().querySelector("output")!.getBoundingClientRect().height,
      ).toBeLessThanOrEqual(24);
    }
    status
      .element()
      .dispatchEvent(new PointerEvent("click", { pointerType: "touch", bubbles: true }));
    const dialog = ui.getByRole("dialog");
    await expect.element(dialog).toBeVisible();
    expect(dialog.element().scrollWidth).toBe(dialog.element().clientWidth);
    await ui.getByRole("button", { name: "Retry saving Bearing vibration" }).click();
    await expect.poll(() => library.unsafe).toBe(false);
    await userEvent.keyboard("{Escape}");
    await expect
      .element(ui.getByRole("button", { name: "Save details, Saved locally" }))
      .toHaveFocus();
  } finally {
    await page.viewport(original.width, original.height);
  }
});
