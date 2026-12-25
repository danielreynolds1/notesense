import { expect, test, vi } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { createPage } from "../../src/model/page";
import { createViewport } from "../../src/model/viewport";
import { PageViewport } from "../../src/ui/viewport/PageViewport";
import { Editor } from "../../src/ui/Editor";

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
        <PageViewport view={createViewport()} onInput={input} />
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

test("the layer panel sits beside wide pages and below narrow ones", async () => {
  const editor = await render(<Editor initialPage={createPage("page", "first")} />);
  const canvas = editor.getByRole("application").element();
  const panel = editor.getByRole("complementary").element();
  const desktopWidth = window.innerWidth;
  const desktopHeight = window.innerHeight;
  expect(canvas.getBoundingClientRect().right).toBeLessThanOrEqual(
    panel.getBoundingClientRect().left,
  );
  try {
    await page.viewport(320, 700);
    await expect.poll(() => canvas.getBoundingClientRect().width).toBe(320);
    expect(canvas.getBoundingClientRect().height).toBeGreaterThan(200);
    expect(canvas.getBoundingClientRect().bottom).toBeLessThanOrEqual(
      panel.getBoundingClientRect().top,
    );
    const title = editor.getByRole("heading", { name: "Untitled page" }).element();
    expect(title.getBoundingClientRect().height).toBeLessThanOrEqual(24);
    expect(
      editor.getByText("Session only").element().getBoundingClientRect().height,
    ).toBeLessThanOrEqual(24);
    expect(document.documentElement.scrollWidth).toBe(window.innerWidth);
    await expect.element(editor.getByRole("button", { name: "Add layer" })).toBeVisible();
  } finally {
    await page.viewport(desktopWidth, desktopHeight);
  }
});
