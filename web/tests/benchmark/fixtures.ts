import { openDatabase, request, transact } from "../../src/storage/database";
import { listPages } from "../../src/storage/catalogue";
import { editions } from "../../src/storage/editions";
import { union } from "../../src/model/geometry";
import { readPage, savePage } from "../../src/storage/pages";
import { preference } from "../../src/storage/preferences";
import { claimPage } from "../../src/storage/writers";
import { mixedPage } from "../fixtures/mixed";
import { densePage } from "./workload";

const db = openDatabase();

async function seed(kind: "mixed" | "dense") {
  const data = await db;
  const page = kind === "mixed" ? mixedPage() : densePage();
  const title = kind === "mixed" ? "Algebra" : "Dense";
  const token = crypto.randomUUID();
  const { owner } = await claimPage(data, page.id, token);
  try {
    await savePage(data, {
      page,
      title,
      token,
      base: null,
      editedAt: Date.now(),
      writeId: crypto.randomUUID(),
    });
  } finally {
    await owner?.release();
  }
}

async function inspect(id: string) {
  const data = await db;
  const { page, entry } = await readPage(data, id);
  return {
    entry,
    place: await preference(data, id),
    last: await preference(data),
    layers: page.layers.map(({ id, visible, locked, items }) => ({
      id,
      visible,
      locked,
      items: items.map((item) => item.id),
      points: items.reduce(
        (count, item) => count + (item.kind === "stroke" ? item.points.length : 0),
        0,
      ),
    })),
  };
}
// Compare the accepted layout to what is actually painted in the separate
// editor tab. Never inject test state into the editor's React tree.
async function inspectWorksheet(title: string) {
  const data = await db;
  const rows = (await listPages(data)).filter((row) => row.title === title);
  if (rows.length !== 1) throw new Error("Expected one saved page named " + title);
  const { page, entry, recovery } = await readPage(data, rows[0]!.id);
  return {
    entry,
    recovery,
    place: await preference(data, page.id),
    items: page.layers.flatMap((l) =>
      l.items.map(({ id, kind, bounds, binding }) => ({ id, kind, bounds, binding })),
    ),
    editions: editions(page.background).map(({ id, layout, source, assets }) => {
      const words = layout.drawings.filter(
        (d) => d.kind === "run" && ["highest", "value"].includes(d.text),
      );
      return {
        id,
        name: source.name,
        bytes: source.bytes.length,
        bounds: layout.bounds,
        drawings: layout.drawings.length,
        images: assets.map((image) => ({ id: image.id, bytes: image.bytes.length })),
        chart: layout.drawings.find((d) => d.kind === "image")?.bounds,
        phrase: words.length === 2 ? union(words.map((w) => w.bounds)) : null,
        cell: layout.regions.find((r) => r.key === "Q2")?.bounds,
      };
    }),
  };
}

Object.assign(window, {
  seed,
  inspectPage: inspect,
  inspectWorksheet,
  damageDiagram: async (key: string[]) =>
    transact(await db, ["images"], "readwrite", async (table) => {
      const images = table("images");
      const row = await request(images.get(key));
      // Damage one byte in the PNG image data, leaving the header readable.
      row.image.bytes[80] ^= 1;
      await request(images.put(row, key));
    }),
  placeFor: async (id: string) => preference(await db, id),
});
