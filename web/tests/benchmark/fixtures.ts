import { openDatabase, pageRange, request, transact } from "../../src/storage/database";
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
  const title = kind === "mixed" ? "Shaft alignment" : "Dense";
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

// The built importer supplied the first approved background. With its tab
// closed, seed the exact stroke workload used by the white page benchmark.
async function seedNotes(id: string) {
  const data = await db;
  const token = crypto.randomUUID();
  const { owner } = await claimPage(data, id, token);
  if (!owner) throw new Error("The report is in use");
  try {
    const base = await readPage(data, id);
    if (base.page.background.kind !== "document" || base.page.layers.some((l) => l.items.length))
      throw new Error("Expected a new empty report");
    await savePage(data, {
      base,
      token,
      title: base.title,
      editedAt: Date.now(),
      writeId: crypto.randomUUID(),
      page: { ...base.page, layers: densePage().layers },
    });
  } finally {
    await owner.release();
  }
}

async function counts(id: string) {
  const names = ["items", "images", "backgrounds", "revisions"] as const;
  return transact(await db, [...names], "readonly", async (table) =>
    Object.fromEntries(
      await Promise.all(
        names.map(async (name) => [name, await request(table(name).count(pageRange(id)))]),
      ),
    ),
  );
}

// Compare the accepted layout to what is actually painted in the separate
// editor tab. Never inject test state into the editor's React tree.
async function inspectAnalysis(title: string) {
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
      // The heading also contains "vibration". Only the adjacent pair below
      // the graph identifies the text the release test circles.
      const words = layout.drawings.filter((d) => d.kind === "run").filter((d) => d.text.trim());
      const peak = words.findIndex(
        (word, i) => word.text === "peak" && words[i + 1]?.text === "vibration",
      );
      return {
        id,
        name: source.name,
        bytes: source.bytes.length,
        bounds: layout.bounds,
        drawings: layout.drawings.length,
        images: assets.map((image) => ({ id: image.id, bytes: image.bytes.length })),
        chart: layout.drawings.find((d) => d.kind === "image")?.bounds,
        phrase: peak < 0 ? null : union([words[peak]!.bounds, words[peak + 1]!.bounds]),
        regions: layout.regions.length,
        trace: layout.regions.find((r) => r.key === "vibration-trace")?.bounds,
        cell: layout.regions.find((r) => r.key === "bearing-rms")?.bounds,
      };
    }),
  };
}

Object.assign(window, {
  seed,
  seedNotes,
  counts,
  inspectPage: inspect,
  inspectAnalysis,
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
