import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { documentPage } from "../fixtures/documentPage";
import { savedPages } from "./savedPages";
import { button, canvas, selected, selectLabel } from "./fixtures/selection";
import { syntheticPointer, nextFrame } from "./fixtures/pointer";

const chooser = () => page.getByRole("combobox", { name: "Background revision" });

async function open(reader = false) {
  const f = await savedPages();
  const original = await f.seed("a", ["Bearing vibration"], documentPage("a"));
  const owner = reader ? (await f.store.claim("a")).owner : null;
  await render(<LibraryEditor library={f.library} />);
  await expect.element(chooser()).toBeVisible();
  const active = f.library.active!;
  expect(active.readOnly).toBe(reader);
  expect((chooser().element() as HTMLSelectElement).value).toBe("three");
  expect([...chooser().element().querySelectorAll("option")].map((o) => o.textContent)).toEqual([
    "1 · Report.html",
    "2 · Report.html",
    "3 · Report.html",
  ]);
  return { ...f, original, active, owner };
}

test("switching by keyboard settles confirmed text once and retains camera and shared Undo", async () => {
  const { active, library, store } = await open();
  await chooser().selectOptions("one");
  await button("Select").click();
  const pen = syntheticPointer(canvas().element());
  await selectLabel(pen);
  await button("Edit").click();
  await userEvent.keyboard("{End} complete");
  const view = active.state.view;
  chooser().element().focus();
  await expect.element(chooser()).toHaveFocus();
  await userEvent.keyboard("2");
  await expect.poll(() => active.state.revisionId).toBe("two");
  expect(active.state.text).toBeNull();
  expect(active.state.history.undo).toHaveLength(1);
  expect(active.state.view).toEqual(view);
  expect(selected()).toEqual([]);
  await expect.poll(() => library.unsafe).toBe(false);
  const after = (await store.read("a")).entry;
  await chooser().selectOptions("one");
  expect(canvas().element().querySelector("[data-text-id=labelA]")?.textContent).toBe(
    "Label A complete",
  );
  expect((await store.read("a")).entry).toEqual(after);
  await button("Undo").click();
  await expect.poll(() => library.unsafe).toBe(false);
  expect(canvas().element().querySelector("[data-text-id=labelA]")?.textContent).toBe("Label A");
});

test.each(["Pan", "Pen", "Eraser", "Select"])(
  "a late %s release cannot edit or navigate a revisited edition",
  async (tool) => {
    const { active, library, original, store } = await open();
    await chooser().selectOptions("one");
    await button(tool).click();
    const old = canvas().element();
    const pointer = syntheticPointer(old);
    if (tool === "Select") await selectLabel(pointer);
    pointer("pointerdown", -20, -12);
    if (tool !== "Pan") pointer("pointermove", 12, 34);
    await nextFrame();
    const view = active.state.view;
    expect(old.hasPointerCapture(7)).toBe(true);
    library.dispatch(library.activation, { type: "view/revision", id: "two" });
    library.dispatch(library.activation, { type: "view/revision", id: "one" });
    await nextFrame();
    expect(old.hasPointerCapture(7)).toBe(false);
    pointer("pointermove", 90, 90);
    pointer("pointerup", 120, 120, { dispatchTo: canvas().element() });
    await nextFrame();
    expect(active.state.activeEdit).toBeNull();
    expect(active.state.selection).toBeNull();
    expect(active.state.page).toEqual(original.page);
    expect(active.state.view).toEqual(view);
    expect((await store.read("a")).entry).toEqual(original.entry);
  },
);

test("a reader can inspect any edition without taking editing rights", async () => {
  const { owner, active, store, original } = await open(true);
  try {
    await chooser().selectOptions("one");
    expect(active.state.revisionId).toBe("one");
    expect(button("Pen").query()).toBeNull();
    await button("Pages, Bearing vibration").click();
    expect(button("Import background revision").query()).toBeNull();
    expect((await store.read("a")).entry).toEqual(original.entry);
  } finally {
    await owner?.release();
  }
});

test("revisiting an edition dismisses a pending import and ignores its old confirmation", async () => {
  const { active, library, original, store } = await open();
  await button("Pages, Bearing vibration").click();
  await button("Import background revision").click();
  await page.getByLabelText("Document file").upload(new File(["# Another report"], "other.md"));
  await expect.element(button("Add revision")).toBeEnabled();
  const confirm = button("Add revision").element() as HTMLButtonElement;
  library.dispatch(library.activation, { type: "view/revision", id: "one" });
  library.dispatch(library.activation, { type: "view/revision", id: "three" });
  await nextFrame();
  expect(confirm.isConnected).toBe(false);
  confirm.click();
  expect(active.state.page).toEqual(original.page);
  expect((await store.read("a")).entry).toEqual(original.entry);
});
