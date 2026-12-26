import { test, expect, onTestFinished, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";
import { accountFixture } from "./accountFixture";
import { Library } from "../../src/library/library";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { newId } from "../../src/ui/newId";
import { Client } from "../../src/sync/client";
import { AccountSync } from "../../src/sync/account";
import type { Hit, Head } from "../../src/sync/protocol";
import { deferred, settle, saved, memory } from "../fixtures/library";
import { createPage } from "../../src/model/page";

const button = (name: string | RegExp) => page.getByRole("button", { name, exact: true });
const input = () => page.getByRole("searchbox");
const list = () => page.getByRole("list", { name: "Recent pages" });
const rows = () => list().getByRole("listitem").elements();
const ids = () => rows().map((row) => row.getAttribute("data-page-id"));
const status = () => page.getByRole("status", { name: "Page results" });
const hit = (id: string, title = "Marine"): Hit => ({
  id,
  title,
  editedAt: 1,
  version: "v" + id,
  field: "note",
  excerpt: "Dolphin",
});
const head = (id: string, title = "Marine"): Head => ({
  id,
  title,
  editedAt: 1,
  version: "v" + id,
  sequence: 1,
  expiresAt: null,
  generation: 1,
});
const reply = (rows: Hit[], after: string | null = null) => Response.json({ rows, after });

async function setup(count = 0) {
  const { owner, store } = await accountFixture();
  const library = new Library(async () => store, newId, Date.now, owner);
  onTestFinished(() => library.close());
  await library.start();
  const sync = new AccountSync(library);
  library.remote = sync;
  await sync.load();
  const client = new Client(
    { owner, label: "A", epoch: "epoch", context: "session", csrf: "token" },
    () => true,
    vi.fn(),
  );
  sync.client = client;
  for (let i = 0; i < count; i++)
    sync.remember(head("p" + String(i).padStart(5, "0"), "Same title"));
  const fetch = vi.spyOn(window, "fetch");
  onTestFinished(() => fetch.mockRestore());
  await render(<LibraryEditor library={library} />);
  await button(/^Pages, /).click();
  await expect.element(input()).toHaveFocus();
  fetch.mockClear();
  return { library, client, sync, fetch };
}

test("cancel obsolete requests even when transport replies in reverse, Enter waits and dismissal wins", async () => {
  const { library, fetch } = await setup();
  const first = deferred<Response>(),
    next = deferred<Response>(),
    last = deferred<Response>();
  fetch
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(next.promise)
    .mockReturnValueOnce(last.promise);
  const active = library.active;
  await input().fill("Dol");
  await expect.poll(() => fetch.mock.calls.length).toBe(1);
  await input().fill("Dolphin");
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => fetch.mock.calls.length).toBe(2);
  expect(fetch.mock.calls.map((call) => call[0])).toEqual(["/api/v1/search", "/api/v1/search"]);
  expect(fetch.mock.calls[0]![1]!.signal!.aborted).toBe(true);
  expect(library.active).toBe(active);
  expect(rows()).toHaveLength(0);
  next.resolve(reply([hit("right")]));
  await expect.poll(ids).toEqual(["right"]);
  first.resolve(reply([hit("old")]));
  await settle();
  expect(ids()).toEqual(["right"]);
  await input().fill("Newest");
  await expect.poll(() => fetch.mock.calls.length).toBe(3);
  await userEvent.keyboard("{Escape}");
  last.resolve(reply([hit("late")]));
  await expect.element(button(/^Pages, /)).toHaveFocus();
  expect(library.active).toBe(active);
  expect(fetch.mock.calls[2]![1]!.signal!.aborted).toBe(true);
});

test("clearing and switching the authentication context invalidate outstanding results", async () => {
  const { sync, client, fetch } = await setup();
  const first = deferred<Response>(),
    next = deferred<Response>();
  fetch
    .mockReturnValueOnce(first.promise)
    .mockReturnValueOnce(next.promise)
    .mockResolvedValue(reply([hit("new")]));
  await input().fill("old");
  await expect.poll(() => fetch.mock.calls.length).toBe(1);
  await input().fill("   ");
  first.resolve(reply([hit("old")]));
  await settle();
  expect(ids()).not.toContain("old");
  await input().fill("Next");
  await expect.poll(() => fetch.mock.calls.length).toBe(2);
  client.stop();
  sync.client = new Client({ ...client.account, context: "another" }, () => true, vi.fn());
  sync.invalidate();
  next.resolve(reply([hit("other")]));
  await expect.poll(ids).toEqual(["new"]);
  expect(fetch).toHaveBeenCalledTimes(3);
});

test("50,000 known pages, 51 tied results and focusable continuation without canvas input", async () => {
  const { library, fetch } = await setup(50000);
  const results = Array.from({ length: 51 }, (_, i) =>
    hit("p" + String(i).padStart(5, "0"), "Same title"),
  );
  const state = library.active!.state;
  fetch.mockImplementation(async (_, init) => {
    const { query, after } = JSON.parse(String(init?.body));
    expect(query).toBe("Dolphin");
    const at = Number(after ?? 0);
    return reply(results.slice(at, at + 20), at < 40 ? String(at + 20) : null);
  });
  expect(rows()).toHaveLength(20);
  const catalogue = vi.spyOn(library, "rows");
  await input().fill("Dolphin");
  await expect.poll(ids).toEqual(results.slice(0, 20).map((r) => r.id));
  const seen = ids();
  for (const start of [20, 40]) {
    const next = button("Next pages");
    (next.element() as HTMLButtonElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(ids).toEqual(results.slice(start, start + 20).map((r) => r.id));
    await expect.poll(() => rows()[0]?.contains(document.activeElement)).toBe(true);
    seen.push(...ids());
  }
  expect(seen).toEqual(results.map((r) => r.id));
  expect(new Set(seen).size).toBe(51);
  await expect.element(button("Next pages")).toBeDisabled();
  await button("Previous pages").click();
  await expect.poll(ids).toEqual(results.slice(20, 40).map((r) => r.id));
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(catalogue).not.toHaveBeenCalled();
  await userEvent.keyboard("{Control>}z{/Control}{ArrowLeft}{Delete}");
  expect(library.active!.state.page).toBe(state.page);
  await input().fill("");
  expect(rows()).toHaveLength(20);
  expect(ids()).toContain(library.active!.id);
});

test("pending renames and body edits shadow server rows, refill the window, and rejoin once acknowledged", async () => {
  const { library, sync, fetch } = await setup();
  const results = Array.from({ length: 24 }, (_, i) =>
    hit("p" + String(i).padStart(2, "0"), "Dolphin"),
  );
  for (const r of results) sync.remember(head(r.id, r.title));
  const pending = (id: string, title: string, kind: "trash" | "save" | "restore" = "save") => {
    const { entry } = saved(createPage(id, "notes"), title, 3);
    library.catalogue.set(id, kind === "trash" ? { ...entry, deletedAt: 1 } : entry);
    sync.queues.set(id, {
      id,
      epoch: "epoch",
      base: "before",
      operations: [{ kind, mutation: "m", revision: 3, writeId: entry.writeId }],
    });
  };
  pending("p00", "Whale");
  pending("p01", "No longer matching");
  pending("p02", "Dolphin", "trash");
  pending("p03", "Dolphin", "restore");
  pending("p22", "Dolphin");
  sync.invalidate();
  fetch.mockImplementation(async (_, init) => {
    const { after, query } = JSON.parse(String(init?.body));
    if (query === "Whale") return reply([]);
    return after ? reply(results.slice(20)) : reply(results.slice(0, 20), "more");
  });
  await input().fill("Dolphin");
  await expect.poll(() => rows().length).toBe(20);
  expect(ids()).toEqual(["p22", ...results.slice(4, 22).map((r) => r.id), "p23"]);
  expect(new Set(ids()).size).toBe(20);
  expect(rows()[0]!.textContent).toContain("Pending title");
  expect(fetch).toHaveBeenCalledTimes(2);
  await input().fill("Whale");
  await expect.poll(ids).toEqual(["p00"]);
  await input().fill("Dolphin");
  await expect.poll(() => ids()[0]).toBe("p22");
  sync.queues.delete("p03");
  sync.queues.delete("p22");
  sync.invalidate();
  await expect.poll(() => ids()[0]).toBe("p03");
  expect(ids().filter((id) => id === "p22")).toHaveLength(1);
  await button("Next pages").click();
  await expect.poll(ids).toEqual(["p23"]);
});

test("failed search explains limited coverage, retries, and displays markup only as text", async () => {
  const { fetch, sync } = await setup();
  const markup =
    '<img src="/hidden" onerror="alert(1)"> <a href="https://example.invalid">Dolphin</a>';
  sync.remember(head("p", "Café"));
  sync.invalidate();
  fetch
    .mockRejectedValueOnce(new Error("network"))
    .mockResolvedValueOnce(reply([{ ...hit("other"), excerpt: markup }]));
  await input().fill("Dolphin");
  await expect.element(status()).toHaveTextContent("No matching titles on this device");
  await expect.element(page.getByText(/Content search failed/)).toBeVisible();
  await button("Retry search").click();
  await expect.poll(ids).toEqual(["other"]);
  expect(rows()[0]!.textContent).toContain(markup);
  expect(rows()[0]!.querySelector("a,img,script,style")).toBeNull();
  expect(rows()[0]!.textContent).toContain("Needs connection");
  expect(status().element().getAttribute("aria-live")).toBe("polite");
  sync.client = null;
  sync.invalidate();
  await input().fill("  FE\u0301 ");
  await expect.poll(ids).toEqual(["p"]);
  await expect.element(page.getByText(/Content search unavailable/)).toBeVisible();
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("browser-only queries keep partial title matches private", async () => {
  const { library } = memory(saved(createPage("x", "notes"), "Dolphins"));
  onTestFinished(() => library.close());
  const fetch = vi.spyOn(window, "fetch");
  onTestFinished(() => fetch.mockRestore());
  await render(<LibraryEditor library={library} />);
  await button(/^Pages, /).click();
  await input().fill(" oLpH ");
  await expect.poll(ids).toEqual(["x"]);
  expect(fetch).not.toHaveBeenCalled();
});

test("an invalidated continuation starts a new first window without mixing snapshots", async () => {
  const { fetch } = await setup();
  const old = Array.from({ length: 20 }, (_, i) => hit("p" + String(i).padStart(3, "0")));
  fetch
    .mockResolvedValueOnce(reply(old, "cursor"))
    .mockResolvedValueOnce(Response.json({ code: "cursor" }, { status: 409 }))
    .mockResolvedValueOnce(reply([hit("fresh")]));
  await input().fill("Dolphin");
  await expect.poll(() => rows().length).toBe(20);
  await button("Next pages").click();
  await expect.poll(ids).toEqual(["fresh"]);
  expect(fetch.mock.calls.map(([, args]) => JSON.parse(String(args?.body)).after)).toEqual([
    undefined,
    "cursor",
    undefined,
  ]);
  expect(button("Previous pages").query()).toBeNull();
});
