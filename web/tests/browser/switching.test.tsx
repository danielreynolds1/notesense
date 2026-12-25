import { StrictMode } from "react";
import { expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { createPage } from "../../src/model/page";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { deferred, memory, saved } from "../fixtures/library";
import { nextFrame } from "./fixtures/pointer";

async function mount() {
  const fixture = memory(
    saved(createPage("a", "notes"), "A", 2),
    saved(createPage("b", "other"), "B"),
  );
  onTestFinished(() => fixture.library.close());
  await render(
    <StrictMode>
      <LibraryEditor library={fixture.library} />
    </StrictMode>,
  );
  await expect.element(page.getByRole("application")).toBeVisible();
  return fixture;
}

async function type(text: string) {
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await page.getByRole("application").click();
  const box = page.getByRole("textbox", { name: "Edit text" });
  await expect.element(box).toHaveFocus();
  await userEvent.keyboard(text);
  return box.element();
}

test("Strict Mode starts once without saving on mount", async () => {
  const { connect, store, library } = await mount();
  expect(library.active?.id).toBe("a");
  expect(connect).toHaveBeenCalledOnce();
  expect(store.read).toHaveBeenCalledOnce();
  expect(store.save).not.toHaveBeenCalled();
});

test("switching finishes confirmed text once on A and ignores a late composition after returning", async () => {
  const { library, store, records } = await mount();
  const box = await type("Final");
  box.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  box.querySelector("p")!.firstChild!.textContent = "Final provisional";
  box.dispatchEvent(
    new InputEvent("input", {
      data: " provisional",
      bubbles: true,
      isComposing: true,
      inputType: "insertCompositionText",
    }),
  );
  await nextFrame();
  expect(store.save).not.toHaveBeenCalled();
  await library.open("b");
  await library.open("a");
  box.dispatchEvent(new CompositionEvent("compositionend", { data: "wrong", bubbles: true }));
  box.dispatchEvent(new InputEvent("input", { data: "late", bubbles: true }));
  await nextFrame();
  expect(store.save).toHaveBeenCalledOnce();
  expect(store.save.mock.calls[0]![0].page.id).toBe("a");
  expect(library.active?.state.history.undo).toHaveLength(1);
  expect(page.getByRole("application").element().querySelector("[data-text-id]")?.textContent).toBe(
    "Final",
  );
  expect(records.get("b")?.page.layers[0]?.items).toEqual([]);
});

test("a late paste cannot revive a blank draft or follow its user onto another page", async () => {
  const { library, store } = await mount();
  await type("   ");
  const text = deferred<string>();
  const read = vi.spyOn(navigator.clipboard, "readText").mockReturnValue(text.promise);
  try {
    await page.getByRole("button", { name: "Format text" }).click();
    await page.getByRole("button", { name: "Paste as plain text" }).click();
    await library.open("b");
    await library.open("a");
    text.resolve("Late");
    await nextFrame();
    expect(library.active?.state.page.layers[0]?.items).toEqual([]);
    expect(library.active?.state.history.undo).toEqual([]);
    expect(store.save).not.toHaveBeenCalled();
  } finally {
    read.mockRestore();
  }
});
