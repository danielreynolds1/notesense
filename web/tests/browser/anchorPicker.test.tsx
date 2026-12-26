import { expect, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { appendRevision, createPage, updateLayer } from "../../src/model/page";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { cell, revision } from "../fixtures/background";
import { sketch, labelA } from "../fixtures/sketches";
import { nextFrame, syntheticPointer } from "./fixtures/pointer";
import { button, canvas, selected } from "./fixtures/selection";
import { savedPages } from "./savedPages";

const attach = () => button("Attach to anchor");
const change = () => button("Reassign anchor");
const detach = () => button("Detach from anchor");
const target = () => page.getByRole("combobox", { name: "Anchor target" });
const chooser = () => page.getByRole("combobox", { name: "Background revision" });

async function open() {
  const f = await savedPages();
  const first = revision("marked", [cell(-100, 10, 200, "Table"), cell(-25, 25, 70)]);
  const sample = updateLayer(createPage("a", "notes", first), "notes", (layer) => ({
    ...layer,
    items: [sketch, labelA],
  }));
  await f.seed("a", ["Bearing vibration"], appendRevision(sample, revision("blank")));
  await render(<LibraryEditor library={f.library} />);
  await chooser().selectOptions("marked");
  await button("Select").click();
  async function both() {
    const point = syntheticPointer(canvas().element());
    point("pointerdown", -120, -60);
    point("pointerup", 50, 15);
    await expect.poll(selected).toEqual(["sketch", "labelA"]);
    return point;
  }
  const pen = await both();
  const active = f.library.active!;
  const items = () => active.state.page.layers[0]!.items;
  const bindings = () => items().map((item) => item.binding?.key);
  return { ...f, active, items, bindings, pen, both };
}

test("keyboard choice distinguishes a nested cell, Escape and Cancel restore focus and an obsolete choice cannot apply", async () => {
  const { bindings, active, items } = await open();
  const before = items();
  expect(target().query()).toBeNull();
  await attach().click();
  await expect.element(target()).toHaveFocus();
  expect([...target().element().querySelectorAll("option")].map((o) => o.textContent)).toEqual([
    "Choose anchor",
    "Table",
    "bearing-rms",
  ]);
  const stale = button("Attach to bearing-rms").element() as HTMLButtonElement;
  await userEvent.keyboard("{Escape}");
  await expect.element(attach()).toHaveFocus();
  expect(stale.isConnected).toBe(false);
  stale.click();
  expect(items()).toBe(before);
  await userEvent.keyboard("{Enter}");
  await button("Cancel").click();
  await expect.element(attach()).toHaveFocus();
  await userEvent.keyboard("{Enter}B{Tab}");
  await expect.element(button("Attach")).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(change()).toHaveFocus();
  expect(bindings()).toEqual(["bearing-rms", "bearing-rms"]);
  expect(items().map((item) => item.bounds)).toEqual(before.map((item) => item.bounds));
  expect(active.state.history.undo).toHaveLength(1);
  expect(target().query()).toBeNull();
  await expect.element(page.getByText("Attached to bearing-rms")).toBeInTheDocument();
  await button("Undo").click();
  expect(items()).toEqual(before);
});

test("mouse and touch targets reassign the set, detachment and fresh ink never inherit a target", async () => {
  const { items, bindings, pen, active } = await open();
  const bounds = items().map((item) => item.bounds);
  await attach().click();
  await button("Attach to bearing-rms").click();
  expect(bindings()).toEqual(["bearing-rms", "bearing-rms"]);
  await change().click();
  const table = button("Attach to Table").element();
  const rect = table.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + 15, rect.top + 12)!;
  expect(hit.closest("button")).toBe(table);
  for (const type of ["pointerdown", "pointerup", "click"])
    hit.dispatchEvent(
      new PointerEvent(type, {
        pointerType: "touch",
        pointerId: 17,
        isPrimary: true,
        bubbles: true,
        clientX: rect.left + 15,
        clientY: rect.top + 12,
      }),
    );
  await expect.poll(bindings).toEqual(["Table", "Table"]);
  expect(items().map((item) => item.bounds)).toEqual(bounds);
  expect(active.state.history.undo).toHaveLength(2);
  await detach().click();
  await expect.element(attach()).toHaveFocus();
  expect(bindings()).toEqual([undefined, undefined]);
  expect(items().map((item) => item.bounds)).toEqual(bounds);
  await attach().click();
  await button("Attach to bearing-rms").click();
  await button("Pen").click();
  pen("pointerdown", 5, 45);
  pen("pointerup", 8, 49);
  await expect.poll(bindings).toEqual(["bearing-rms", "bearing-rms", undefined]);
  expect(attach().query()).toBeNull();
});

test("a revision with no targets still allows detachment at the fallback position", async () => {
  const { bindings, items, both } = await open();
  await attach().click();
  await button("Attach to bearing-rms").click();
  await chooser().selectOptions("blank");
  await both();
  const original = items().map((item) => item.bounds);
  await change().click();
  await expect.element(page.getByText("No eligible anchors in this revision.")).toBeVisible();
  expect(target().query()).toBeNull();
  await button("Cancel").click();
  await detach().click();
  expect(bindings()).toEqual([undefined, undefined]);
  expect(items().map((item) => item.bounds)).toEqual(original);
});

test.each(["revision", "lock", "hide"])(
  "a %s change retires the selection and every old target",
  async (cause) => {
    const { active, bindings, library } = await open();
    await attach().click();
    const stale = button("Attach to bearing-rms").element() as HTMLButtonElement;
    const visit = library.activation;
    if (cause === "revision") {
      library.dispatch(visit, { type: "view/revision", id: "blank" });
      library.dispatch(visit, { type: "view/revision", id: "marked" });
    } else if (cause === "lock") {
      library.dispatch(visit, { type: "layer/lock", id: "notes", locked: true });
      library.dispatch(visit, { type: "layer/lock", id: "notes", locked: false });
    } else {
      library.dispatch(visit, { type: "layer/toggle", id: "notes" });
      library.dispatch(visit, { type: "layer/toggle", id: "notes" });
    }
    await nextFrame();
    expect(active.state.selection).toBeNull();
    expect(stale.isConnected).toBe(false);
    stale.click();
    expect(bindings()).toEqual([undefined, undefined]);
    expect(attach().query()).toBeNull();
  },
);
