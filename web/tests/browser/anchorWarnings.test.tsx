import { expect, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { createPage, appendLayer, appendRevision, updateLayer } from "../../src/model/page";
import { translateItem } from "../../src/model/placement";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { revision, cell } from "../fixtures/background";
import { sketch, labelA } from "../fixtures/sketches";
import { button, canvas } from "./fixtures/selection";
import { savedPages } from "./savedPages";
import { syntheticPointer } from "./fixtures/pointer";

const chooser = () => page.getByRole("combobox", { name: "Background revision" });
const warning = () => button("1 unanchored note");
const markers = () => document.querySelectorAll("[data-missing-anchor]");
const target = { key: "bearing-rms", reference: "first" };

async function open() {
  const f = await savedPages();
  const first = createPage(
    "a",
    "findings",
    revision("first", [cell(0, 30, 100), cell(0, 300, 100, "vibration-trace")]),
  );
  const observation = translateItem({ ...labelA, binding: target }, { x: 4000, y: 4000 });
  const findings = updateLayer(first, "findings", (l) => ({
    ...l,
    name: "Findings",
    locked: true,
    items: [observation],
  }));
  const withDraft = updateLayer(appendLayer(findings, "draft"), "draft", (l) => ({
    ...l,
    name: "Draft",
    visible: false,
    items: [{ ...sketch, binding: { ...target, key: "vibration-trace" } }],
  }));
  const withMargin = updateLayer(appendLayer(withDraft, "margin"), "margin", (l) => ({
    ...l,
    name: "Margins",
    items: [labelA],
  }));
  const original = await f.seed("a", ["Test"], appendRevision(withMargin, revision("missing")));
  await render(<LibraryEditor library={f.library} />);
  await expect.element(warning()).toBeVisible();
  return { ...f, original, active: f.library.active!, observation };
}

test("locate an off-screen locked observation by name while leaving hidden notes, Fit, history and the save alone", async () => {
  const { active, store, original, observation } = await open();
  expect(markers()).toHaveLength(0);
  expect(
    page.getByText("1 unanchored note", { exact: true }).element().getAttribute("aria-live"),
  ).toBe("polite");
  await warning().click();
  await expect.element(button("Close warnings")).toHaveFocus();
  const dialog = page.getByRole("dialog", { name: "1 unanchored note" });
  expect(dialog.element().textContent).toContain("Locked");
  expect(dialog.element().textContent).not.toContain("Draft");
  await userEvent.keyboard("{Escape}");
  await expect.element(warning()).toHaveFocus();
  await warning().click();
  await button("Locate bearing-rms, Findings · Text 1").click();
  const { left, right, top, bottom } = observation.bounds;
  expect(active.state.view.centre).toEqual({ x: (left + right) / 2, y: (top + bottom) / 2 });
  expect(active.state.view.zoom).toBe(1);
  expect(markers()).toHaveLength(1);
  expect(markers()[0]?.textContent).toBe("bearing-rms");
  expect(getComputedStyle(markers()[0]!).pointerEvents).toBe("none");
  const rect = canvas().element().getBoundingClientRect();
  const label = markers()[0]!.lastElementChild!.getBoundingClientRect();
  expect(label.top).toBeGreaterThanOrEqual(rect.top);
  expect(label.right).toBeLessThanOrEqual(rect.right);
  expect(
    canvas()
      .element()
      .contains(document.elementFromPoint(label.left + 1, label.top + 1)),
  ).toBe(true);
  expect(active.state.page).toEqual(original.page);
  await button("Fit visible notes").click();
  const fit = active.state.view;
  await chooser().selectOptions("first");
  expect(warning().query()).toBeNull();
  expect(markers()).toHaveLength(0);
  await button("Fit visible notes").click();
  expect(active.state.view).toEqual(fit);
  expect(active.state.history.undo).toHaveLength(0);
  expect((await store.read("a")).entry).toEqual(original.entry);
});

test("hidden matches are never counted and missing notes neither block drawing nor mask a save failure", async () => {
  const { store, library, active } = await open();
  await button("Show Draft").click();
  await expect.element(button("2 unanchored notes")).toBeVisible();
  expect(markers()).toHaveLength(1);
  expect(markers()[0]?.textContent).toBe("vibration-trace");
  await button("Hide Findings").click();
  await expect.element(warning()).toBeVisible();
  await expect.poll(() => library.unsafe).toBe(false);
  vi.spyOn(store, "save").mockRejectedValueOnce(new Error("Out of space"));
  await button("Pen").click();
  const pen = syntheticPointer(canvas().element());
  pen("pointerdown", -90, -20);
  pen("pointerup", -90, -25);
  await expect.element(button("Save details, Save failed")).toBeVisible();
  expect(active.state.page.layers.at(-1)!.items).toHaveLength(2);
  await warning().click();
  await button("Locate vibration-trace, Draft · Stroke 1").click();
  await expect.element(button("Save details, Save failed")).toBeVisible();
  await chooser().selectOptions("first");
  expect(warning().query()).toBeNull();
  expect(markers()).toHaveLength(0);
  await expect.element(button("Save details, Save failed")).toBeVisible();
});
