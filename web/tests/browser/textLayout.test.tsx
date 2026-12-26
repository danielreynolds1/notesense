import { assert, expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { Editor } from "../../src/ui/Editor";
import { measureTextSize } from "../../src/ui/text/layout";
import { readDocument } from "../../src/ui/text/schema";
import { highlight, label, line, mixedPage } from "../fixtures/mixed";
import { choose } from "./fixtures/layerControls";

test("mixed items retain paint slots at 125% through visibility and reordering", async () => {
  const notes = mixedPage();
  const overlap = { ...highlight, id: "over" };
  const initialPage = {
    ...notes,
    layers: notes.layers.map((layer) =>
      layer.id === "findings"
        ? { ...layer, items: [line, label, highlight] }
        : layer.id === "notes"
          ? { ...layer, items: [overlap] }
          : layer,
    ),
  };
  const editor = await render(<Editor initialPage={initialPage} />);
  const canvas = editor.getByRole("application").element();
  const ids = () =>
    Array.from(
      canvas.querySelectorAll<HTMLElement>("[data-text-id],[data-stroke-id]"),
      (e) => e.dataset.textId ?? e.dataset.strokeId,
    );
  const box = () => canvas.querySelector<HTMLElement>("[data-text-id=label]");
  await expect.poll(ids).toEqual(["over", "line", "label", "highlight"]);
  await editor.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => box()?.getBoundingClientRect().width).toBe(200);
  const rect = canvas.getBoundingClientRect();
  const x = rect.left + rect.width / 2 + 100,
    y = rect.top + rect.height / 2 + 25;
  const front = () =>
    document.elementFromPoint(x, y)?.closest("[data-stroke-id]")?.getAttribute("data-stroke-id");
  expect(front()).toBe("highlight");
  await editor.getByRole("button", { name: "Hide Findings" }).click();
  await expect.poll(ids).toEqual(["over"]);
  await editor.getByRole("button", { name: "Show Findings" }).click();
  await expect.poll(ids).toEqual(["over", "line", "label", "highlight"]);
  await choose("Notes", "Move up");
  await expect.poll(ids).toEqual(["line", "label", "highlight", "over"]);
  expect(front()).toBe("over");
});

test("text keeps its measured height and last line at different scales and Fit", async () => {
  const editor = await render(<Editor initialPage={mixedPage()} />);
  const canvas = editor.getByRole("application").element();
  const text = editor.getByText("Last line", { exact: false });
  await expect.element(text).toBeVisible();
  const box = canvas.querySelector<HTMLElement>("[data-text-id=label]");
  assert.isNotNull(box);
  expect(box.querySelector("strong")).toHaveTextContent("First");
  expect(box.querySelector("h2")).toHaveStyle({ textAlign: "center" });
  const { height } = measureTextSize(readDocument(label.doc), 160);
  expect(box.getBoundingClientRect().height).toBeCloseTo(height, 1);
  const { innerWidth, innerHeight } = window;
  try {
    await editor.getByRole("button", { name: "Zoom in" }).click();
    await page.viewport(920, 680);
    await expect.poll(() => box.getBoundingClientRect().height).toBeCloseTo(height * 1.25, 1);
    const rect = canvas.getBoundingClientRect();
    await expect
      .poll(() => box.getBoundingClientRect().left)
      .toBeCloseTo(rect.left + rect.width / 2 + 50, 1);
    await editor.getByRole("button", { name: "Fit visible notes" }).click();
    await expect.element(editor.getByText("X 40")).toBeVisible();
    await expect.element(editor.getByText("Y 45")).toBeVisible();
    expect(text.element().getBoundingClientRect().bottom).toBeLessThan(rect.bottom);
    expect(canvas.querySelector("[data-text-id=distant]")).toBeNull();
  } finally {
    await page.viewport(innerWidth, innerHeight);
  }
});
