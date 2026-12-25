import { initialTools } from "../../src/editor/tools";
import { createStroke } from "../../src/model/ink";
import { appendStroke, eraseStrokes, toggleLayer, type Page } from "../../src/model/page";
import { openDatabase, request, transact } from "../../src/storage/database";
import { decodePage, encodeItem, encodePage } from "../../src/storage/document";
import { readPage, savePage, type Snapshot } from "../../src/storage/pages";
import { densePage } from "./workload";

const title = "Dense";
const encode = (page: Page) => encodePage({ title, page }, encodeItem);
const count = (page: Page) => page.layers.reduce((n, layer) => n + layer.items.length, 0);

async function measure<T>(operation: () => Promise<T>) {
  const channel = new MessageChannel();
  const begin = performance.now();
  const queued = new Promise<number>((resolve) => {
    channel.port1.onmessage = () => resolve(performance.now() - begin);
    channel.port2.postMessage(null);
  });
  const pending = operation();
  const start = performance.now() - begin;
  const result = await pending;
  const complete = performance.now() - begin;
  const event = await queued;
  channel.port1.close();
  channel.port2.close();
  return { result, times: { start, complete, event } };
}

async function benchmark(mode: "full" | "incremental", runs: number) {
  const db = await openDatabase(mode);
  let page = densePage();
  let base: Snapshot | null = null;
  let revision = 0;
  const token = "benchmark";
  await transact(db, ["writers"], "readwrite", (table) =>
    request(
      table("writers").add({ token, method: "lease", expiresAt: Date.now() + 600_000 }, page.id),
    ),
  );
  const save = async () => {
    revision++;
    if (mode === "incremental") {
      base = await savePage(db, {
        base,
        page,
        title,
        token,
        writeId: "save-" + revision,
        editedAt: Date.now(),
      });
    } else {
      const snapshot = encode(page);
      await transact(db, ["revisions"], "readwrite", (table) =>
        request(table("revisions").put(snapshot, revision % 2)),
      );
    }
  };
  const load = async () => {
    if (mode === "incremental") return readPage(db, page.id);
    const raw = await transact(db, ["revisions"], "readonly", (table) =>
      request(table("revisions").get(revision % 2)),
    );
    return decodePage(raw);
  };
  const records = async () => {
    if (mode === "full") return count(page);
    const keys = await request(db.transaction("items").objectStore("items").getAllKeys());
    return keys.filter((key) => Array.isArray(key) && key[3] === revision).length;
  };
  const bytes = new Blob([JSON.stringify(encode(page))]).size;
  const initial = await measure(save);
  const initialWrites = await records();
  const samples = [];
  for (let i = -1; i < runs; i++) {
    const id = "added-" + i;
    const dot = createStroke(id, initialTools.pen, [{ x: i, y: -10.5 }]);
    for (const action of ["draw", "visibility", "erase", "reopen"]) {
      if (action === "reopen") {
        const { result, times } = await measure(load);
        if (
          result.title !== title ||
          JSON.stringify(encode(result.page)) !== JSON.stringify(encode(page))
        )
          throw new Error("Reopening changed the page");
        if (i >= 0) samples.push({ action, ...times, writes: 0 });
        continue;
      }
      if (action === "draw") page = appendStroke(page, "notes", dot);
      if (action === "visibility") page = toggleLayer(page, "review");
      if (action === "erase") page = eraseStrokes(page, "notes", new Set([id]));
      const { times } = await measure(save);
      const writes = await records();
      if (mode === "incremental" && writes !== (action === "draw" ? 1 : 0))
        throw new Error("Unexpected payload writes");
      if (i >= 0) samples.push({ action, ...times, writes });
    }
  }
  const retained = await request(db.transaction("revisions").objectStore("revisions").count());
  if (retained !== 2 || initialWrites !== 3025 || count(page) !== 3025)
    throw new Error("Unexpected retention or stroke count");
  db.close();
  return { bytes, initial: initial.times, initialWrites, retained, samples };
}

Object.assign(window, { benchmark });
