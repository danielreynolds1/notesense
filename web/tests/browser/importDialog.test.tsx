import { expect, onTestFinished, test, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { editions } from "../../src/storage/editions";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { documentPage } from "../fixtures/documentPage";
import { deferred, memory, saved, settle } from "../fixtures/library";
import htmlReport from "../fixtures/bearing-vibration.html?raw";
import markdownReport from "../fixtures/bearing-vibration.md?raw";
import { savedPages } from "./savedPages";

const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const picker = () => page.getByLabelText("Document file");
const canvas = () => page.getByRole("application");
const file = (name = "sample.html", content = htmlReport) => new File([content], name);
const append = "Import background revision";
const create = "Import document";

async function review(title: string, destination: string, input: File) {
  await button("Pages, " + title).click();
  await button(destination).click();
  await expect.element(picker()).toHaveFocus();
  await picker().upload(input);
  await expect.element(page.getByRole("region", { name: "Document preview" })).toBeVisible();
}

test("preview the file and warnings, cancel and import the same file twice into independent saved pages", async () => {
  const { library, store } = await savedPages();
  await render(<LibraryEditor library={library} />);
  const example = file("review.html", htmlReport + '<p style="position:absolute">Margin</p>');
  await review("Untitled page", create, example);
  await expect.element(page.getByText(/review.html · Preview ready/)).toBeVisible();
  await expect.element(page.getByText("Positioned content uses normal text flow.")).toBeVisible();
  expect(await store.list()).toEqual([]);
  await userEvent.keyboard("{Escape}");
  await expect.element(button(create)).toHaveFocus();
  expect(button(append).query()).toBeNull();
  expect(library.rows()).toHaveLength(1);
  await button(create).click();
  await picker().upload(example);
  await expect.element(button("Create page")).toBeEnabled();
  const prepared = document.querySelector("dialog canvas")!.getAttribute("aria-label");
  await button("Create page").click();
  await expect.element(canvas()).toHaveFocus();
  await expect.poll(() => library.unsafe).toBe(false);
  const first = library.active!;
  expect(first.title).toBe("Bearing vibration");
  expect(first.state.page.layers).toMatchObject([{ visible: true, locked: false, items: [] }]);
  expect(canvas().element().querySelector("canvas")?.getAttribute("aria-label")).toBe(prepared);
  expect((await store.read(first.id)).revision).toBe(1);
  await review("Bearing vibration", create, example);
  await button("Create page").click();
  await expect.poll(() => library.unsafe).toBe(false);
  const second = library.active!;
  expect(first.id).not.toBe(second.id);
  expect(first.state.selectedLayerId).not.toBe(second.state.selectedLayerId);
  expect(first.state.revisionId).not.toBe(second.state.revisionId);
  expect(library.rows("Bearing vibration")).toHaveLength(2);
  const layers = second.state.page.layers;
  await review("Bearing vibration", append, file("bearing-vibration.md", markdownReport));
  const dialog = page.getByRole("dialog", { name: append });
  expect(dialog.element().textContent).toContain("#" + second.id.slice(-6));
  expect(dialog.element().textContent).toContain(
    "Revision 2 · All revisions use the same notes. Edits appear on every revision. The page title stays the same.",
  );
  expect(dialog.element().textContent).toContain("The original file is saved in this browser.");
  expect(dialog.element().textContent).toContain("bearing-vibration.md");
  await button("Add revision").click();
  await expect.element(canvas()).toHaveFocus();
  await expect.poll(() => library.unsafe).toBe(false);
  expect(library.active).toBe(second);
  await expect.element(button("Save details, Saved locally")).toBeVisible();
  expect(page.getByText(/^(Shared|Only me)$/).query()).toBeNull();
  expect(second.title).toBe("Bearing vibration");
  expect(second.state.page.layers).toBe(layers);
  expect(editions((await store.read(second.id)).page.background)).toHaveLength(2);
  expect(editions((await store.read(first.id)).page.background)).toHaveLength(1);
  library.rename(library.activation, "Edited");
  await expect.poll(() => library.unsafe).toBe(false);
  expect((await store.read(first.id)).title).toBe("Bearing vibration");
  await button("Pages, Edited").click();
  await button("New page").click();
  expect(library.active!.state.page.background.kind).toBe("white");
});

test("a merged measurement cell identifies the file and leaves the saved analysis untouched", async () => {
  const { library, seed, store } = await savedPages();
  const saved = await seed("vib", ["Bearing vibration"], documentPage("vib"));
  await render(<LibraryEditor library={library} />);
  await button("Pages, Bearing vibration").click();
  const original = library.active!.state.page;
  button(append).element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(picker()).toHaveFocus();
  const name = "VIB-17 (Run 2).HTML";
  await picker().upload(file(name, '<table><tr><td colspan="2">RMS 3 mm/s</td></tr></table>'));
  const message = "Split merged table cells before importing this report.";
  await expect.element(page.getByText(message)).toBeVisible();
  expect(page.getByRole("dialog", { name: append }).element().textContent).toContain(
    name + " · " + message,
  );
  await expect.element(button("Add revision")).toBeDisabled();
  await userEvent.keyboard("{Escape}");
  await expect.element(button(append)).toHaveFocus();
  expect(library.active!.state.page).toBe(original);
  expect((await store.read("vib")).entry).toEqual(saved.entry);
});

test("invalid file, encoding or empty content disables confirmation until a replacement preview is ready", async () => {
  const { library, store } = await savedPages();
  await render(<LibraryEditor library={library} />);
  await button("Pages, Untitled page").click();
  await button(create).click();
  for (const [input, warning] of [
    [file("no.txt"), /Choose an HTML or Markdown file/],
    [new File([new Uint8Array([0xff])], "broken.html"), /Save the document as UTF-8/],
    [file("empty.md", ""), /document is empty/],
  ] as const) {
    await picker().upload(input);
    await expect.element(page.getByText(warning)).toBeVisible();
    await expect.element(button("Create page")).toBeDisabled();
  }
  await picker().upload(file());
  await expect.element(button("Create page")).toBeEnabled();
  await button("Cancel").click();
  await expect.element(button(create)).toHaveFocus();
  expect(await store.list()).toEqual([]);
});

test.each(["replacement", "cancel", "owner", "revisit"])(
  "late file reads do not survive %s",
  async (cause) => {
    const records = [saved(documentPage("a"), "A", 2), saved(documentPage("b"), "B")];
    const { library, store } = memory(...records);
    onTestFinished(() => library.close());
    let current = true;
    store.claim.mockImplementationOnce(async () => ({
      entry: records[0]!.entry,
      owner: {
        token: "visit",
        current: () => current,
        renew: async () => current,
        release: async () => {},
      },
    }));
    await render(<LibraryEditor library={library} />);
    await button("Pages, A").click();
    await button(append).click();
    const pending = deferred<ArrayBuffer>();
    const read = vi.spyOn(File.prototype, "arrayBuffer").mockReturnValueOnce(pending.promise);
    try {
      await picker().upload(file("old.html"));
      await expect.element(page.getByText(/Preparing preview/)).toBeVisible();
      expect(read).toHaveBeenCalledOnce();
      if (cause === "replacement") {
        await picker().upload(file("new.md", markdownReport));
        await expect.element(button("Add revision")).toBeEnabled();
      } else if (cause === "cancel") await button("Cancel").click();
      else if (cause === "owner") {
        current = false;
        await library.resume();
      } else {
        await library.open("b");
        await library.open("a");
      }
      pending.resolve(new TextEncoder().encode(htmlReport).buffer);
      await settle();
      if (cause === "replacement") {
        await expect.element(page.getByText(/new.md · Preview ready/)).toBeVisible();
        await button("Add revision").click();
        expect(store.save).toHaveBeenCalledOnce();
        expect(editions(library.active!.state.page.background).at(-1)?.source.name).toBe("new.md");
      } else {
        expect(button("Add revision").query()).toBeNull();
        expect(store.save).not.toHaveBeenCalled();
        expect(library.active!.state.revisionId).toBe("three");
      }
    } finally {
      read.mockRestore();
    }
  },
);

test("an expired owner cannot accept a ready preview or import into the new reader visit", async () => {
  const record = saved(documentPage("a"), "A");
  const { library, store } = memory(record);
  onTestFinished(() => library.close());
  let current = true;
  store.claim.mockImplementationOnce(async () => ({
    entry: record.entry,
    owner: {
      token: "visit",
      current: () => current,
      renew: async () => current,
      release: async () => {},
    },
  }));
  await render(<LibraryEditor library={library} />);
  await review("A", append, file());
  current = false;
  await button("Add revision").click();
  await expect.element(button("Edit a copy")).toBeVisible();
  expect(store.save).not.toHaveBeenCalled();
  await button("Pages, A").click();
  expect(button(append).query()).toBeNull();
});
