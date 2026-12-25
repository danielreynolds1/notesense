import { expect, test } from "vitest";
import { render } from "vitest-browser-react";
import { prepareDocument } from "../../src/importer/client";
import { createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import { syntheticPointer } from "./fixtures/pointer";
import { button, canvas, selected } from "./fixtures/selection";
import { choose } from "./fixtures/layerControls";
import worksheet from "../fixtures/worksheet.html?raw";
import { PageViewport } from "../../src/ui/viewport/PageViewport";
import { DocumentPreview } from "../../src/ui/pages/DocumentPreview";
import { initialTools } from "../../src/editor/tools";
import lesson from "../fixtures/lesson.md?raw";

test("the worksheet stays passive and behind every editable layer, with usable white margins", async () => {
  const { revision } = await prepareDocument(
    { name: "worksheet.html", format: "html", bytes: new TextEncoder().encode(worksheet) },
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
  expect(paper.getAttribute("aria-label")).toContain("highest value");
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
  "identical %s preview and saved page pixels for text, diagrams and answer space",
  async (format) => {
    const { revision } = await prepareDocument(
      {
        name: "Growth",
        format,
        bytes: new TextEncoder().encode(format === "html" ? worksheet : lesson),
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
    const diagram = layout.drawings.find((r) => r.kind === "image")!;
    const x = diagram.bounds.left + 432 + 30,
      y = diagram.bounds.top + 44;
    const green = (target: HTMLCanvasElement) =>
      target.getContext("2d")!.getImageData(x, y, 1, 1).data[1];
    await expect.poll(() => green(preview)).toBeGreaterThan(140);
    await expect.poll(() => green(paper)).toBeGreaterThan(140);
    expect(paper.getAttribute("aria-label")).toContain("highest value");
    expect(layout.regions[0]?.key).toBe("Q2");
    expect([preview.width, preview.height]).toEqual([paper.width, paper.height]);
    expect(preview.toDataURL() === paper.toDataURL()).toBe(true);
  },
);
