import { expect, test } from "vitest";
import { page, userEvent, type Locator } from "vitest/browser";
import { render } from "vitest-browser-react";
import { appendRevision, createPage, updateLayer } from "../../src/model/page";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { cell, revision } from "../fixtures/background";
import { labelA } from "../fixtures/sketches";
import htmlReport from "../fixtures/bearing-vibration.html?raw";
import markdownReport from "../fixtures/bearing-vibration.md?raw";
import { selectedRevision } from "../../src/model/background";
import { frame } from "../../src/model/placement";
import { button, canvas, selectLabel } from "./fixtures/selection";
import { syntheticPointer, nextFrame } from "./fixtures/pointer";
import { savedPages } from "./savedPages";

const widths = [681, 680, 521, 520, 320];
const chooser = () => page.getByRole("combobox", { name: "Background revision" });
function within(width: number, controls: Locator[]) {
  for (const control of controls) {
    const element = control.element();
    const box = element.getBoundingClientRect();
    const label = element.getAttribute("aria-label") ?? element.textContent;
    expect(box.left, label).toBeGreaterThanOrEqual(0);
    expect(box.right, label).toBeLessThanOrEqual(width);
    expect(box.width, label).toBeGreaterThanOrEqual(32);
    expect(box.height, label).toBeGreaterThanOrEqual(32);
    expect(box.bottom, label).toBeLessThanOrEqual(700);
  }
  expect(document.documentElement.scrollWidth).toBe(width);
}

test("document controls remain usable at toolbar, panel and phone breakpoints with a missing attachment", async () => {
  const size = [innerWidth, innerHeight] as const;
  try {
    const { seed, library } = await savedPages();
    const key = "Sensor A " + "x".repeat(120);
    const original = createPage("a", "notes", revision("one", [cell(-10, 10, 60, key)]));
    const withLabel = updateLayer(original, "notes", (layer) => ({
      ...layer,
      items: [{ ...labelA, binding: { key, reference: "one" } }],
    }));
    await seed(
      "a",
      ["Bearing vibration " + "y".repeat(160)],
      appendRevision(withLabel, revision("two")),
    );
    await render(<LibraryEditor library={library} />);
    await button("Select").click();
    const pen = syntheticPointer(canvas().element());
    await selectLabel(pen);
    for (const width of widths) {
      await page.viewport(width, 700);
      await nextFrame();
      const controls = [
        chooser(),
        button("Find document"),
        button("1 unanchored note"),
        button("Reassign anchor"),
        button("Detach from anchor"),
      ];
      within(width, controls);
      for (let i = 1; i < controls.length; i++) {
        expect(controls[i - 1]!.element().getBoundingClientRect().right).toBeLessThanOrEqual(
          controls[i]!.element().getBoundingClientRect().left,
        );
      }
      within(
        width,
        [
          "Save details, Saved locally",
          "Fit visible notes",
          "Reset view",
          "Zoom in",
          "Zoom out",
          "Pan",
          "Select",
          "Undo",
          "Redo",
          "Edit",
          "Delete selection",
          "Hide Layer 1",
          "Add layer",
        ].map(button),
      );
      expect(canvas().element().clientHeight).toBeGreaterThan(200);
      chooser().element().focus();
      for (const control of controls.slice(1)) {
        await userEvent.tab();
        await expect.element(control).toHaveFocus();
      }
      await button("Reassign anchor").click();
      await expect.element(page.getByText(/No eligible anchors/)).toBeVisible();
      within(width, [button("Cancel")]);
      await userEvent.keyboard("{Escape}");
      await expect.element(button("Reassign anchor")).toHaveFocus();
      await button("1 unanchored note").click();
      within(width, [button("Close warnings"), page.getByRole("button", { name: /^Locate / })]);
      await userEvent.keyboard("{Escape}");
      await expect.element(button("1 unanchored note")).toHaveFocus();
    }
    await chooser().selectOptions("one");
    await selectLabel(syntheticPointer(canvas().element()));
    await button("Reassign anchor").click();
    within(320, [
      page.getByRole("combobox", { name: "Anchor target" }),
      button("Attach"),
      button("Cancel"),
    ]);
    await button("Cancel").click();
    await button("Find document").click();
    expect(canvas().element().clientHeight).toBeGreaterThan(200);
  } finally {
    await page.viewport(...size);
  }
});

test("preview wide documents without scrolling the page and accept both destinations by keyboard at phone width", async () => {
  const size = [innerWidth, innerHeight] as const;
  try {
    const { library } = await savedPages();
    await render(<LibraryEditor library={library} />);
    await page.viewport(320, 700);
    await button("Pages, Untitled page").click();
    await button("Import document").click();
    const file = page.getByLabelText("Document file");
    const input = new File(
      [htmlReport + '<p style="position:absolute">Moved</p>'],
      "long-name-".repeat(16) + ".html",
    );
    await file.upload(input);
    await expect.element(button("Create page")).toBeEnabled();
    const preview = page.getByRole("region", { name: "Document preview" });
    const warnings = page.getByRole("region", { name: "Import warnings" });
    for (const width of widths) {
      await page.viewport(width, 700);
      await nextFrame();
      within(width, [file, button("Actual size"), button("Cancel"), button("Create page")]);
      await expect.element(warnings).toBeVisible();
      expect(preview.element().clientHeight).toBeGreaterThan(90);
      expect(preview.element().closest("dialog")!.scrollWidth).toBeLessThan(width);
    }
    await button("Actual size").click();
    expect(preview.element().scrollWidth).toBeGreaterThan(320);
    preview.element().scrollTo({ left: 800, top: 500 });
    await nextFrame();
    expect(preview.element().scrollLeft).toBeGreaterThan(0);
    expect(document.documentElement.scrollWidth).toBe(320);
    button("Cancel").element().focus();
    await userEvent.tab();
    await expect.element(button("Create page")).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(canvas()).toHaveFocus();
    expect(canvas().element().clientHeight).toBeGreaterThan(200);
    await button("Pages, Bearing vibration").click();
    button("Import background revision").element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(file).toHaveFocus();
    await file.upload(new File(["# Revision\n\nNew content"], "revision.md"));
    await expect.element(button("Add revision")).toBeEnabled();
    within(320, [button("Actual size"), button("Add revision"), button("Cancel")]);
    button("Add revision").element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(canvas()).toHaveFocus();
    await expect.poll(() => library.unsafe).toBe(false);
    await chooser().selectOptions("1 · " + input.name);
    await button("Find document").click();
    within(320, [
      button("Find document"),
      chooser(),
      button("Reset view"),
      button("Fit visible notes"),
    ]);
  } finally {
    await page.viewport(...size);
  }
});

test("follow the graph and measurement independently through both corrections in the guide", async () => {
  const { library, store } = await savedPages();
  await render(<LibraryEditor library={library} />);
  async function accept(content: string, name: string, first = false) {
    await button(first ? "Pages, Untitled page" : "Pages, Bearing vibration").click();
    await button(first ? "Import document" : "Import background revision").click();
    await page.getByLabelText("Document file").upload(new File([content], name));
    const confirm = button(first ? "Create page" : "Add revision");
    await expect.element(confirm).toBeEnabled();
    await confirm.click();
    await expect.element(canvas()).toHaveFocus();
    await expect.poll(() => library.unsafe).toBe(false);
  }
  await accept(htmlReport, "bearing-vibration.html", true);
  const active = library.active!;
  const current = () => selectedRevision(active.state.page.background, active.state.revisionId)!;
  const region = (key: string) => current().layout.regions.find((r) => r.key === key)!.bounds;
  const pen = syntheticPointer(canvas().element());
  async function mark(key: string, x: number, y: number, offsets: [number, number][]) {
    await button("Pen").click();
    const { centre, zoom } = active.state.view;
    const sx = (x - centre.x) * zoom,
      sy = (y - centre.y) * zoom;
    offsets.forEach(([dx, dy], i) => {
      const type = i === 0 ? "pointerdown" : i === offsets.length - 1 ? "pointerup" : "pointermove";
      pen(type, sx + dx, sy + dy);
    });
    await button("Select").click();
    pen("pointerdown", sx - 20, sy - 20);
    pen("pointerup", sx + 20, sy + 20);
    await button("Attach to anchor").click();
    await page.getByRole("combobox", { name: "Anchor target" }).selectOptions(key);
    await button("Attach").click();
    const item = active.state.page.layers[0]!.items.at(-1)!;
    expect(item.binding?.key).toBe(key);
    return item;
  }
  await button("Find document").click();
  const graph = region("vibration-trace");
  const circle = await mark(
    "vibration-trace",
    graph.left + 72,
    graph.top + 13,
    Array.from({ length: 17 }, (_, i) => [
      9 * Math.cos((i * Math.PI) / 8),
      9 * Math.sin((i * Math.PI) / 8),
    ]),
  );
  const cell = region("bearing-rms");
  const tick = await mark(
    "bearing-rms",
    (cell.left + cell.right) / 2,
    (cell.top + cell.bottom) / 2,
    [
      [-5, 0],
      [0, 5],
      [5, -5],
    ],
  );
  await button("Hide Layer 1").click();
  expect(canvas().element().querySelector("[data-stroke-id]")).toBeNull();
  await accept(markdownReport, "bearing-vibration.md");
  await button("Show Layer 1").click();
  await button("Find document").click();
  const view = () => frame(active.state.page.background, active.state.revisionId)!;
  const moved = view().resolve(tick);
  expect(moved.missing).toBe(false);
  expect(moved.item.bounds).not.toEqual(tick.bounds);
  const paragraph = region("bearing-rms");
  const x = (moved.item.bounds.left + moved.item.bounds.right) / 2;
  expect(Math.abs(x - (paragraph.left + paragraph.right) / 2)).toBeLessThan(2);
  const corrected = view().resolve(circle);
  expect(corrected.missing).toBe(false);
  const trace = region("vibration-trace");
  const { left, right, top, bottom } = corrected.item.bounds;
  // The orange peak in the corrected JPEG is at (483, 42).
  expect(Math.abs((left + right) / 2 - trace.left - 483)).toBeLessThan(9);
  expect(Math.abs((top + bottom) / 2 - trace.top - 42)).toBeLessThan(9);
  await accept(markdownReport.replace("{#bearing-rms}\n", ""), "unmarked.md");
  await button("1 unanchored note").click();
  await button("Locate bearing-rms, Layer 1 · Stroke 1").click();
  expect(view().resolve(tick)).toMatchObject({ missing: true, item: moved.item });
  expect(view().resolve(circle)).toMatchObject({ missing: false, item: corrected.item });
  const head = (await store.read(active.id)).entry;
  await chooser().selectOptions("1 · bearing-vibration.html");
  expect(view().resolve(tick).item).toBe(tick);
  expect(view().resolve(circle).item).toBe(circle);
  expect(button("1 unanchored note").query()).toBeNull();
  expect((await store.read(active.id)).entry).toEqual(head);
});
