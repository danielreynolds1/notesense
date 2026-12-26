import { expect, onTestFinished, test } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { createPage } from "../../src/model/page";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { deferred, memory, saved } from "../fixtures/library";
import { mixedPage } from "../fixtures/mixed";
import { syntheticPointer } from "./fixtures/pointer";

const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const pages = () => button(/^Pages, /);
const search = () => page.getByRole("searchbox", { name: "Search pages" });
const current = () => page.getByRole("status", { name: "Save status" });
const a = saved({ ...mixedPage(), id: "a-shared" }, "Bearing vibration", 3);
const b = saved(createPage("b-shared", "layer"), "Bearing vibration", 3);
const c = saved(createPage("c", "c1"), "Thermal survey", 1);

async function setup() {
  const fixture = memory(a, b, c);
  onTestFinished(() => fixture.library.close());
  await render(<LibraryEditor library={fixture.library} />);
  await expect.element(pages()).toBeVisible();
  return fixture;
}

test("filter duplicate titles, open by identity, rename, cancel and create through the title", async () => {
  const { library, records } = await setup();
  await pages().click();
  await expect.element(search()).toHaveFocus();
  await search().fill("VIB");
  const results = page.getByRole("list", { name: "Recent pages" }).getByRole("listitem");
  expect(results.elements()).toHaveLength(2);
  expect(results.elements()[0]?.textContent).toContain("#a-shared");
  expect(results.elements()[1]?.textContent).toContain("#b-shared");
  await search().fill("");
  expect(results.elements()).toHaveLength(3);
  await button(/Bearing vibration.*#b-shared/).click();
  await expect.poll(() => library.active?.id).toBe("b-shared");
  await expect.element(page.getByRole("application")).toHaveFocus();
  await pages().click();
  await button("Rename page").click();
  const title = page.getByRole("textbox", { name: "Page title" });
  await title.fill("  Run 2  ");
  await button("Rename").click();
  await expect.poll(() => records.get("b-shared")?.title).toBe("Run 2");
  await button("Rename page").click();
  await title.fill("  ");
  await expect.element(button("Rename")).toBeDisabled();
  await button("Cancel").click();
  expect(library.active?.title).toBe("Run 2");
  expect(results.elements()[0]?.querySelector('[aria-current="page"]')?.textContent).toMatch(
    /^Run 2.*Current$/,
  );
  await button("New page").click();
  await expect.element(button("Pages, Untitled page")).toBeVisible();
  await expect.element(current()).toHaveTextContent("Saved locally");
  expect(records.size).toBe(4);
});

test("readers can navigate, reopen and copy the latest page but no input changes its source", async () => {
  const { library, records, store, places } = await setup();
  const stale = library.activation;
  store.claim.mockResolvedValueOnce({ entry: b.entry, owner: null });
  await library.open("b-shared");
  const visit = library.activation;
  await expect.element(current()).toHaveTextContent("Read-only");
  for (const action of ["Add layer", "Pen", "Undo", "Hide Layer 1"])
    await expect.element(button(action)).not.toBeInTheDocument();
  const canvas = page.getByRole("application");
  const point = syntheticPointer(canvas.element());
  point("pointerdown", 0, 0);
  point("pointermove", 40, 10);
  point("pointerup", 40, 10);
  await canvas.click();
  await userEvent.keyboard("{Control>}z{/Control}{Delete}{ArrowLeft}");
  await button("Zoom in").click();
  expect(library.active?.state.view.zoom).toBe(1.25);
  library.dispatch(stale, { type: "layer/add", id: "old" });
  library.dispatch(visit, { type: "history/replay", direction: "undo" });
  library.dispatch(visit, { type: "layer/toggle", id: "layer" });
  library.rename(visit, "Forbidden");
  library.flush();
  expect(library.active?.state.page).toEqual(b.page);
  expect(places.has("b-shared")).toBe(false);
  expect(places.get("last")).toBe("a-shared");
  expect(store.save).not.toHaveBeenCalled();
  await pages().click();
  await expect.element(button("Rename page")).not.toBeInTheDocument();
  await button("Close pages").click();
  const latest = saved({ ...mixedPage(), id: "b-shared" }, "Latest", 4);
  records.set("b-shared", latest);
  await button("Edit a copy").click();
  await expect.element(button("Pages, Latest (copy)")).toBeVisible();
  await expect.element(current()).toHaveTextContent("Saved locally");
  expect(library.active?.state.page.layers).toEqual(latest.page.layers);
  await button("Add layer").click();
  expect(records.get("b-shared")).toEqual(latest);
  await library.open("b-shared");
  expect(library.active?.readOnly).toBe(false);
  expect(library.active?.state.page).toEqual(latest.page);
});

test("failed background work, later Retry and save details are visible and announced", async () => {
  const { library, store } = await setup();
  const pending = deferred<never>();
  store.save.mockReturnValueOnce(pending.promise);
  await button("Add layer").click();
  await expect.element(current()).toHaveTextContent("Saving");
  await pages().click();
  await button(/Thermal survey/).click();
  await expect.element(button("Save details, Saved locally, 1 saving")).toBeVisible();
  pending.reject(new DOMException("Full", "QuotaExceededError"));
  await expect.element(button("Save details, Saved locally, 1 unsaved")).toBeVisible();
  await expect.element(current()).toHaveAttribute("aria-live", "polite");
  await expect.element(current()).toHaveTextContent("Saved locally, 1 unsaved");
  await button(/Save details/).click();
  await expect.element(page.getByText(/Clearing site data can remove both/)).toBeVisible();
  await expect.element(page.getByText(/storage is full/)).toBeVisible();
  await button("Retry saving Bearing vibration").click();
  await expect.poll(() => library.unsafe).toBe(false);
  await button("Close pages").click();
  await expect.element(button("Save details, Saved locally")).toBeVisible();
  expect(library.active?.id).toBe("c");
});

test("a failed view write warns separately from saved content and can be retried", async () => {
  const { library, store } = await setup();
  store.remember.mockRejectedValueOnce(new Error("Unavailable"));
  await button("Zoom in").click();
  library.flush();
  await expect.element(button("Save details, Saved locally, View not saved")).toBeVisible();
  expect(store.save).not.toHaveBeenCalled();
  expect(library.unsafe).toBe(false);
  await button(/Save details/).click();
  await button("Retry view").click();
  await expect.poll(() => library.active?.placeFailed).toBe(false);
  expect(store.save).not.toHaveBeenCalled();
});
