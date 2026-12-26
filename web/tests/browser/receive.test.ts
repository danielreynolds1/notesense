import { expect, onTestFinished, test, vi } from "vitest";
import { newId } from "../../src/ui/newId";
import { AccountView } from "../../src/sync/view";
import { refreshPage } from "../../src/sync/open";
import { Client } from "../../src/sync/client";
import { download, headOf } from "../../src/sync/receive";
import { createPage } from "../../src/model/page";
import { Library } from "../../src/library/library";
import { request, transact } from "../../src/storage/database";
import { pack } from "../../src/sync/content";
import { deferred } from "../fixtures/library";
import { illustrated } from "../fixtures/documentPage";
import { accountFixture, base, queue, submit } from "./accountFixture";

async function stored() {
  const { owner, store, db } = await accountFixture();
  const access = await store.claim("p");
  const initial = await store.save({
    base: null,
    page: createPage("p", "notes", illustrated()),
    title: "Old",
    editedAt: 1,
    token: access.owner!.token,
    writeId: "first",
  });
  await access.owner!.release();
  await submit(db, 1);
  const library = new Library(async () => store, newId, Date.now, owner);
  onTestFinished(() => library.close());
  await library.start();
  const view = new AccountView(library);
  const saved = (await base(db))!;
  const head = { ...saved.head, title: "Changed", version: "v2", sequence: 2 };
  const expected = { head, items: [], manifest: { ...saved.remote, title: "Changed" } };
  view.heads.set("p", head);
  const client = new Client(
    { owner, csrf: "token", context: "ctx", label: "Owner", epoch: "epoch" },
    () => true,
    vi.fn(),
  );
  const fetch = vi.spyOn(window, "fetch");
  onTestFinished(() => fetch.mockRestore());
  return { db, library, view, initial, client, fetch, expected, saved };
}
for (const problem of ["truncated", "newer", "changed"])
  test("a " + problem + " download leaves the last complete page intact", async () => {
    const { db, library, client, fetch, expected, view, initial } = await stored();
    const { edition, objects } = await pack("p", illustrated("second"), newId);
    const manifest = {
      ...expected.manifest,
      formatVersion: problem === "newer" ? 999 : 2,
      page: {
        ...expected.manifest.page,
        background: [...expected.manifest.page.background, edition],
      },
    };
    fetch.mockImplementation(async (input) => {
      const url = new URL(String(input), location.href);
      if (url.pathname.endsWith("/head"))
        return url.search && problem === "changed"
          ? Response.json({ code: "stale" }, { status: 412 })
          : Response.json(expected.head);
      if (url.pathname.includes("/objects/")) {
        const file = objects.find((item) => url.pathname.endsWith(item.upload.id))!;
        return new Response(
          file.bytes.slice(
            0,
            problem === "truncated" && file.upload.kind === "image" ? -1 : undefined,
          ),
        );
      }
      return Response.json({ ...expected, manifest });
    });
    await refreshPage(view, client, "p", library.visitGuard(), true);
    expect(view.downloads.get("p")).toContain("last local copy");
    expect(library.active?.title).toBe("Old");
    expect((await library.store!.read("p")).entry).toEqual(initial.entry);
    expect((await base(db))?.head.version).toBe("server1");
    expect(await queue(db)).toBeUndefined();
  });

for (const change of ["composition", "drawing", "saving", "revisit", "stale writer", "sign-out"])
  test("a late replacement is fenced during " + change, async () => {
    const { db, library, client, fetch, expected, view } = await stored();
    const gate = deferred<Response>();
    const entered = deferred<void>();
    fetch.mockImplementation(async (input) => {
      const url = new URL(String(input), location.href);
      if (!url.pathname.endsWith("/head")) return Response.json(expected);
      if (!url.search) return Response.json(expected.head);
      entered.resolve();
      return gate.promise;
    });
    const work = refreshPage(view, client, "p", library.visitGuard(), true);
    await entered.promise;
    const active = library.active!;
    if (change === "composition") {
      active.dispatch({ type: "tool/select", tool: "text" });
      active.dispatch({ type: "text/start", id: "draft", layerId: "notes", at: { x: 1, y: 1 } });
    }
    if (change === "drawing") {
      active.dispatch({ type: "tool/select", tool: "pen" });
      active.dispatch({
        type: "ink/start",
        id: "draft",
        layerId: "notes",
        tool: "pen",
        touch: false,
      });
    }
    if (change === "saving") active.rename("Local");
    if (change === "revisit") {
      library.create("B");
      await library.settle();
      await library.open("p");
    }
    if (change === "stale writer")
      await transact(db, ["writers"], "readwrite", (t) => request(t("writers").delete("p")));
    if (change === "sign-out") client.stop();
    gate.resolve(Response.json(expected.head));
    await work;
    expect(library.active!.title).toBe(change === "saving" ? "Local" : "Old");
    if (change === "composition") expect(active.state.text?.id).toBe("draft");
    if (change === "drawing") expect(active.state.activeEdit?.kind).toBe("ink");
    expect((await base(db))!.head.version).toBe("server1");
  });

test("a clean update reuses checked editions, preserves valid zoom and clears only the target's history", async () => {
  const { db, library, client, fetch, expected, view } = await stored();
  library.create("Other");
  const other = library.active!;
  other.dispatch({ type: "layer/add", id: "more" });
  await library.settle();
  await library.open("p");
  const active = library.active!;
  active.dispatch({ type: "layer/rename", id: "notes", name: "Local" });
  await library.settle();
  await submit(db, 2);
  expected.head.version = "v3";
  expected.head.sequence = 3;
  const after = (await base(db))!;
  const remote = { ...after.remote, title: "Changed" };
  view.heads.set("p", expected.head);
  active.dispatch({ type: "view/zoom", direction: "in" });
  expect(active.state.history.undo.length).toBe(1);
  fetch.mockImplementation(async (input) =>
    Response.json(
      String(input).includes("/head") ? expected.head : { ...expected, manifest: remote },
    ),
  );
  const header = await headOf(client, "p");
  expect(
    (await download(client, header, { base: after, snapshot: active.base! })).named.title,
  ).toBe("Changed");
  await refreshPage(view, client, "p", library.visitGuard(), true);
  expect(active.title).toBe("Changed");
  expect(active.state.view.zoom).toBe(1.25);
  expect(active.state.history.undo).toHaveLength(0);
  expect(other.state.history.undo).toHaveLength(1);
  expect(await queue(db)).toBeUndefined();
  expect(fetch.mock.calls.some(([url]) => String(url).includes("/objects/"))).toBe(false);
});
