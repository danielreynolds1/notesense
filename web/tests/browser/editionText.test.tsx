import { useReducer } from "react";
import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import { page, userEvent } from "vitest/browser";
import { initialiseEditor, reduceEditor, type EditorState } from "../../src/editor/reducer";
import { EditorSurface } from "../../src/ui/Editor";
import { two } from "../fixtures/editions";
import { deferred } from "../fixtures/library";
import { button, canvas, selectLabel } from "./fixtures/selection";
import { nextFrame, syntheticPointer } from "./fixtures/pointer";

async function open() {
  const initial = initialiseEditor(two);
  let current: EditorState = initial;
  function Harness() {
    const [state, send] = useReducer(reduceEditor, {
      ...initial,
      view: { ...initial.view, centre: { x: 1000, y: 1000 } },
    });
    current = state;
    return (
      <EditorSurface
        state={state}
        send={send}
        header={
          <button
            type="button"
            onClick={() =>
              send({ type: "view/revision", id: state.revisionId === "r2" ? "r1" : "r2" })
            }
          >
            Other edition
          </button>
        }
      />
    );
  }
  await render(<Harness />);
  await button("Select").click();
  const pen = syntheticPointer(canvas().element());
  await selectLabel(pen);
  await button("Edit").click();
  const box = page.getByRole("textbox", { name: "Edit text" });
  await expect.element(box).toHaveFocus();
  return { get: () => current, box: box.element(), pen };
}

test("finish unchanged by identity then edit and resize the visible label in its current frame", async () => {
  const { get, pen } = await open();
  const saved = two.layers[0]!.items[1];
  expect(get().text?.original).toBe(saved);
  expect(get().text?.position).toEqual({ x: 950, y: 970 });
  await button("Done").click();
  expect(get().page).toBe(two);
  await button("Text").click();
  pen("pointerdown", -30, -20);
  pen("pointerup", -30, -20);
  await expect.element(page.getByRole("textbox")).toHaveFocus();
  await userEvent.keyboard("{End} explanation that wraps onto several lines{Escape}");
  const label = () => get().page.layers[0]!.items[1]!;
  expect(label().bounds.bottom).toBeGreaterThan(1010);
  expect(label().bounds.left).toBe(950);
  expect(label().binding?.reference).toBe("r2");
  const edge = label().bounds.right;
  button("Resize text box").element().focus();
  await userEvent.keyboard("{ArrowRight}");
  expect(label().bounds.right).toBe(edge + 1);
  button("Move selection").element().focus();
  await userEvent.keyboard("{ArrowLeft}");
  expect(label().bounds.left).toBe(949);
  expect(label().binding?.key).toBe("bearing-rms");
  expect(get().history.undo).toHaveLength(3);
});
test("settle only confirmed text, ignore late composition and paste after returning", async () => {
  const { get, box } = await open();
  const pending = deferred<string>();
  const read = vi.spyOn(navigator.clipboard, "readText").mockReturnValue(pending.promise);
  try {
    await userEvent.keyboard("{End} final");
    await button("Format text").click();
    await button("Paste as plain text").click();
    box.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    box.querySelector("p")!.firstChild!.textContent = "provisional";
    box.dispatchEvent(
      new InputEvent("input", {
        bubbles: true,
        isComposing: true,
        inputType: "insertCompositionText",
      }),
    );
    await nextFrame();
    await button("Other edition").click();
    expect(get().revisionId).toBe("r1");
    await button("Other edition").click();
    box.dispatchEvent(new CompositionEvent("compositionend", { data: "late", bubbles: true }));
    pending.resolve("late paste");
    await nextFrame();
    expect(get().revisionId).toBe("r2");
    expect(get().text).toBeNull();
    expect(get().history.undo).toHaveLength(1);
    expect(canvas().element().querySelector("[data-text-id=labelA]")?.textContent).toBe(
      "Label A final",
    );
  } finally {
    read.mockRestore();
  }
});
