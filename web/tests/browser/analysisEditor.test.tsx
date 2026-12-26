import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { prepareDocument } from "../../src/importer/client";
import type { Bounds } from "../../src/model/geometry";
import { createPage } from "../../src/model/page";
import { selectedRevision } from "../../src/model/background";
import { findDocument, createViewport } from "../../src/model/viewport";
import { Editor } from "../../src/ui/Editor";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { savedPages } from "./savedPages";
import { syntheticPointer } from "./fixtures/pointer";
import { button, canvas, selected } from "./fixtures/selection";
import { choose } from "./fixtures/layerControls";
import htmlReport from "../fixtures/bearing-vibration.html?raw";
import { PageViewport } from "../../src/ui/viewport/PageViewport";
import { DocumentPreview } from "../../src/ui/pages/DocumentPreview";
import { initialTools } from "../../src/editor/tools";
import markdownReport from "../fixtures/bearing-vibration.md?raw";
import mount from "../fixtures/sensor-mount.png?inline";

const withSetup = htmlReport + `<img src="${mount}" alt="Sensor A on the bearing housing" />`;

// Both the trace peak and the mounted sensor are orange. Wait for the actual
// images before comparing canvases so two empty placeholders cannot pass.
function hasOrange(target: HTMLCanvasElement, x: number, y: number, width: number, height: number) {
  const data = target.getContext("2d")!.getImageData(x, y, width, height).data;
  return data.some((red, i) => i % 4 === 0 && red > data[i + 1]! + 75 && data[i + 3]! > 128);
}

test("the report stays passive and behind every editable layer, with usable white margins", async () => {
  const { revision } = await prepareDocument(
    { name: "bearing-vibration.html", format: "html", bytes: new TextEncoder().encode(htmlReport) },
    new AbortController().signal,
  );
  const editor = await render(<Editor initialPage={createPage("page", "notes", revision)} />);
  const area = canvas().element();
  const paper = area.querySelector("canvas")!;
  const point = syntheticPointer(area);
  const tap = (x: number, y: number) => {
    point("pointerdown", x, y);
    point("pointerup", x, y);
  };
  expect(paper).toBe(area.firstElementChild);
  expect(getComputedStyle(paper).pointerEvents).toBe("none");
  expect(paper.tabIndex).toBe(-1);
  expect(paper.getAttribute("aria-label")).toContain("peak vibration");
  expect(editor.getByText("Read-only").element().closest("li")?.querySelector("button")).toBeNull();
  await button("Highlighter").click();
  tap(0, 80);
  await expect.poll(() => area.querySelector("[data-stroke-id]")).not.toBeNull();
  await button("Select").click();
  tap(0, 80);
  await expect.poll(selected).toHaveLength(1);
  tap(40, 80);
  await expect.poll(selected).toHaveLength(0);
  await button("Add layer").click();
  await button("Pen").click();
  tap(0, -60);
  await expect.poll(() => area.querySelectorAll("[data-stroke-id]")).toHaveLength(2);
  await choose("Layer 2", "Move down");
  await button("Eraser").click();
  tap(0, -60);
  await expect.poll(() => area.querySelectorAll("[data-stroke-id]")).toHaveLength(1);
  await button("Hide Layer 2").click();
  await button("Hide Layer 1").click();
  await expect.poll(() => area.querySelectorAll("[data-stroke-id]")).toHaveLength(0);
  await button("Pan").click();
  point("pointerdown", 0, 0);
  point("pointermove", -50, 30);
  point("pointerup", -50, 30);
  await expect.element(editor.getByText("X 50", { exact: true })).toBeVisible();
  expect(area.firstElementChild).toBe(paper);
  await expect.element(canvas()).toHaveFocus();
});

test.each(["markdown", "html"] as const)(
  "identical %s preview and saved page pixels for text, diagrams and empty cells",
  async (format) => {
    const { revision } = await prepareDocument(
      {
        name: "Bearing vibration",
        format,
        bytes: new TextEncoder().encode(format === "html" ? withSetup : markdownReport),
      },
      new AbortController().signal,
    );
    const { layout } = revision;
    const size = { width: 864, height: 700 };
    const view = { size, centre: { x: 0, y: 350 }, zoom: 1 };
    const root = await render(
      <>
        <div className="flex flex-col" style={{ width: size.width + 2, height: size.height + 38 }}>
          <DocumentPreview revision={revision} />
        </div>
        <PageViewport
          revision={structuredClone(revision)}
          view={view}
          tools={initialTools}
          target={undefined}
          onInput={() => {}}
          activeEdit={null}
          layers={[]}
        />
      </>,
    );
    const preview = root
      .getByRole("region", { name: "Document preview" })
      .element()
      .querySelector("canvas")!;
    const paper = canvas().element().querySelector("canvas")!;
    const images = layout.drawings.filter((r) => r.kind === "image");
    expect(images).toHaveLength(format === "html" ? 2 : 1);
    for (const {
      bounds: { left, top, right, bottom },
    } of images) {
      for (const target of [preview, paper]) {
        await expect
          .poll(() => hasOrange(target, left + 432, top, right - left, bottom - top))
          .toBe(true);
      }
    }
    expect(paper.getAttribute("aria-label")).toContain("peak vibration");
    expect(layout.regions.map((r) => r.key)).toEqual(["vibration-trace", "bearing-rms"]);
    expect(layout.regions[0]?.bounds).toEqual(images[0]?.bounds);
    expect([preview.width, preview.height]).toEqual([paper.width, paper.height]);
    expect(preview.toDataURL() === paper.toDataURL()).toBe(true);
  },
);

test("hide a graph mark and table note, then reopen both over the approved report at phone width", async () => {
  const { library, store } = await savedPages();
  const preview = await prepareDocument(
    { name: "rig.html", format: "html", bytes: new TextEncoder().encode(withSetup) },
    new AbortController().signal,
  );
  await library.start();
  library.beginImport("new")!.confirm(preview);
  const editor = await render(<LibraryEditor library={library} />);
  await button("Find document").click();
  const active = library.active!;
  const { layout } = preview.revision;
  const graph = layout.regions.find((r) => r.key === "vibration-trace")!.bounds;
  const cell = layout.regions.find((r) => r.key === "bearing-rms")!.bounds;
  const setup = layout.drawings.find(
    (r) => r.kind === "image" && r.alt.startsWith("Sensor A"),
  )!.bounds;
  expect(setup.top).toBeGreaterThan(cell.bottom);
  const peak = { x: graph.left + 72, y: graph.top + 13 };
  const label = { x: cell.left + 40, y: cell.top + 30 };

  const area = canvas().element();
  const paper = area.querySelector("canvas")!;
  const { centre, zoom } = active.state.view;
  const visible = ({ left, top, right, bottom }: Bounds) =>
    hasOrange(
      paper,
      paper.width / 2 + (left - centre.x) * zoom,
      paper.height / 2 + (top - centre.y) * zoom,
      (right - left) * zoom,
      (bottom - top) * zoom,
    );
  await expect.poll(() => visible(graph) && visible(setup)).toBe(true);
  const approved = paper.toDataURL();
  const pen = syntheticPointer(area);
  function tap({ x, y }: { x: number; y: number }) {
    pen("pointerdown", (x - centre.x) * zoom, (y - centre.y) * zoom);
    pen("pointerup", (x - centre.x) * zoom, (y - centre.y) * zoom);
  }
  await button("Pen").click();
  tap(peak);
  await button("Text").click();
  tap(label);
  await expect.element(page.getByRole("textbox", { name: "Edit text" })).toHaveFocus();
  await userEvent.keyboard("Check mount{Escape}");
  await button("Hide Layer 1").click();
  await expect.poll(() => library.unsafe).toBe(false);
  expect(area.querySelector("[data-stroke-id], [data-text-id]")).toBeNull();
  expect(paper.toDataURL() === approved).toBe(true);
  const { page: saved } = await store.read(active.id);
  expect(selectedRevision(saved.background)?.layout).toEqual(layout);
  expect(saved.layers[0]?.visible).toBe(false);
  await editor.unmount();

  const size = [innerWidth, innerHeight] as const;
  try {
    await page.viewport(320, 700);
    await render(<Editor initialPage={saved} />);
    await button("Find document").click();
    await button("Show Layer 1").click();
    const surface = canvas().element();
    const rect = surface.getBoundingClientRect();
    const view = findDocument(createViewport(rect), layout.bounds);
    expect(view.zoom).toBeLessThan(zoom);
    const dot = surface.querySelector("[data-stroke-id]")!.getBoundingClientRect();
    const text = surface.querySelector("[data-text-id]")!;
    expect(text.textContent).toBe("Check mount");
    const box = text.getBoundingClientRect();
    for (const [x, y, point] of [
      [dot.x + dot.width / 2, dot.y + dot.height / 2, peak],
      [box.x, box.y, label],
    ] as const) {
      expect(
        Math.abs(x - rect.x - rect.width / 2 - (point.x - view.centre.x) * view.zoom),
      ).toBeLessThan(1);
      expect(
        Math.abs(y - rect.y - rect.height / 2 - (point.y - view.centre.y) * view.zoom),
      ).toBeLessThan(1);
    }
  } finally {
    await page.viewport(...size);
  }
});
