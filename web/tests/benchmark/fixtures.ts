import { openDatabase } from "../../src/storage/database";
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
Object.assign(window, { seed, inspectPage: inspect });
