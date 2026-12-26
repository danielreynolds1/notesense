import { expect, test } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";
import { selectedRevision } from "../../src/model/background";
import { appendRevision, toggleLayer } from "../../src/model/page";
import { documentStores, pageRange, request, transact } from "../../src/storage/database";
import { readPage, savePage } from "../../src/storage/pages";
import { LibraryEditor } from "../../src/ui/LibraryEditor";
import { documentPage, illustrated } from "../fixtures/documentPage";
import { savedPages } from "./savedPages";

const button = (name: string) => page.getByRole("button", { name, exact: true });

async function recoveryFixture(hidden = false) {
  const f = await savedPages();
  await f.seed("other", ["Other"]);
  const report = documentPage("report");
  const base = await f.seed("report", ["Before"], hidden ? toggleLayer(report, "notes") : report);
  const { owner } = await f.store.claim("report");
  const save = {
    title: "Bearing vibration",
    base,
    writeId: "append",
    token: owner!.token,
    editedAt: Date.now(),
    page: appendRevision(base.page, illustrated("last")),
  };
  await f.store.save(save);
  await owner!.release();
  await transact(f.db, ["preferences"], "readwrite", (table) =>
    request(table("preferences").put("report", "last")),
  );
  return { ...f, save };
}

function original(db: IDBDatabase) {
  return transact(
    db,
    ["revisions", "items", "catalogue", ...documentStores],
    "readonly",
    async (table) =>
      Promise.all([
        request(table("catalogue").get("report")),
        ...(["revisions", "items", ...documentStores] as const).map((name) =>
          request(table(name).getAll(pageRange("report"))),
        ),
      ]),
  );
}

test.each(["missing", "corrupt"])(
  "a %s saved diagram reserves its space in protected notes and permits recovering only a complete predecessor",
  async (damage) => {
    const { db, library, store, save } = await recoveryFixture();
    await transact(db, ["images"], "readwrite", async (table) => {
      const key = ["report", "last", "chart"];
      const images = table("images");
      if (damage === "missing") images.delete(key);
      else {
        const row = await request(images.get(key));
        row.image.bytes[80] ^= 1;
        images.put(row, key);
      }
    });
    const before = await original(db);
    await render(<LibraryEditor library={library} />);
    await expect.element(button("Pages, Bearing vibration")).toBeVisible();
    await expect.element(page.getByText(/Diagram unavailable in revision 4/)).toBeVisible();
    expect(button("Edit a copy").query()).toBeNull();
    const active = library.active!;
    expect(active.readOnly).toBe(true);
    expect(active.rights).toBeNull();
    const damaged = selectedRevision(active.state.page.background)!;
    const good = illustrated("last");
    expect(damaged.assets).toEqual([]);
    expect(damaged.layout.drawings).toEqual([
      { ...good.layout.drawings[0], asset: null },
      good.layout.drawings[1],
    ]);
    expect(active.state.page.layers).toEqual(save.page.layers);
    active.dispatch({ type: "layer/add", id: "unsafe" });
    active.rename("unsafe");
    library.flush();
    expect(active.dirty).toBe(false);
    await expect(store.copy("report", "invalid")).rejects.toMatchObject({ reason: "damaged" });
    await expect(
      savePage(db, { ...save, base: active.base, page: active.state.page }),
    ).rejects.toMatchObject({ reason: "damaged" });
    await button("Pages, Bearing vibration").click();
    await button("Recover as a copy").click();
    await expect.element(button("Pages, Before (recovered)")).toBeVisible();
    await expect.poll(() => library.unsafe).toBe(false);
    const recovered = await readPage(db, library.active!.id);
    expect(recovered.page.background).toEqual(save.base.page.background);
    expect(recovered.page.layers).toEqual(save.page.layers);
    expect(library.active!.readOnly).toBe(false);
    await library.open("other");
    expect(library.active!.title).toBe("Other");
    expect(await original(db)).toEqual(before);
  },
);

test.each(["absent", "invalid", "unscalable"])(
  "an %s reference layout exposes only validated saved coordinates",
  async (damage) => {
    const { db, library, save } = await recoveryFixture();
    await transact(db, ["backgrounds"], "readwrite", async (table) => {
      const key = ["report", "one"];
      const backgrounds = table("backgrounds");
      if (damage === "absent") backgrounds.delete(key);
      else {
        const row = await request(backgrounds.get(key));
        if (damage === "unscalable") {
          // Positive and finite, but even a one-unit offset overflows when
          // converted to a fraction of this damaged reference cell.
          const rect = row.edition.layout.regions[0].bounds;
          rect.left = 0;
          rect.right = Number.MIN_VALUE;
        } else row.edition.layout.drawings[1].glyphs[0][0] = 99;
        backgrounds.put(row, key);
      }
    });
    const before = await original(db);
    await render(<LibraryEditor library={library} />);
    await expect.element(page.getByText(/alignment cannot be verified/)).toBeVisible();
    expect(library.active?.readOnly).toBe(true);
    expect(library.active?.state.page).toEqual({ ...save.page, background: { kind: "white" } });
    await button("Pages, Bearing vibration").click();
    await expect.element(page.getByText(/No readable previous version/)).toBeVisible();
    expect(await original(db)).toEqual(before);
  },
);

test.each(["layout", "drawing", "ordinal", "binding", "foreign image", "hidden geometry"])(
  "reject %s damage without opening a partially validated page",
  async (damage) => {
    const { db, library } = await recoveryFixture(true);
    await transact(db, ["backgrounds", "images", "items"], "readwrite", async (table) => {
      const key = ["report", "one"];
      const row = await request(table("backgrounds").get(key));
      const images = table("images");
      const items = table("items");
      if (damage === "layout") row.edition.layout.version = 3;
      if (damage === "drawing") row.edition.layout.drawings[0].kind = "markup";
      if (damage === "ordinal") row.ordinal = 3;
      if (damage === "foreign image") {
        const image = await request(images.get([...key, "chart"]));
        image.pageId = "other";
        images.put(image, [...key, "chart"]);
      }
      if (damage === "binding" || damage === "hidden geometry") {
        const itemKey = (await request(items.getAllKeys(pageRange("report"))))[0]!;
        const item = await request(items.get(itemKey));
        if (damage === "binding") item.binding.key = "missing";
        else {
          if (item.kind === "text") item.bounds.top = NaN;
          else item.points[0].y = Infinity;
          table("backgrounds").delete(["report", "last"]);
        }
        items.put(item, itemKey);
      }
      table("backgrounds").put(row, key);
    });
    const before = await original(db);
    await library.start();
    expect(library.active?.id).toBe("other");
    expect(library.unreadable.get("report")?.message).toContain(
      ["layout", "drawing"].includes(damage) ? "different version" : "damaged",
    );
    expect(await original(db)).toEqual(before);
  },
);
