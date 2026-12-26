import assert from "node:assert/strict";
import test from "node:test";
import {
  appendRevision,
  appendStroke,
  eraseStrokes,
  updateLayer,
  type Page,
} from "../../web/src/model/page";
import { encodeItem, encodePage, type StoredItem } from "../../web/src/storage/document";
import { createStroke } from "../../web/src/model/ink";
import { difference, type Outline } from "../../web/src/sync/delta";
import { materialise } from "../../web/src/sync/content";
import { densePage } from "../../web/tests/benchmark/workload";
import { illustrated } from "../../web/tests/fixtures/documentPage";
import { mixedPage, highlight } from "../../web/tests/fixtures/mixed";
import { fixture } from "./pages";
import { resolvePatch } from "../src/resolve";

function outline(page: Page, base?: Page): Outline {
  const full = encodePage(
    { page, title: "Testing" },
    (item, layer) =>
      [
        item.id,
        base?.layers.find((l) => l.id === layer)?.items.includes(item) ? 1 : base ? 2 : 1,
      ] as const,
  );
  const bg = page.background;
  return {
    ...full,
    page: {
      ...full.page,
      background:
        bg.kind === "white" ? bg : { kind: "document", revisions: bg.revisions.map((e) => e.id) },
    },
  };
}
function delta(base: Page | null, page: Page) {
  return difference(base ? outline(base) : null, outline(page, base ?? undefined), (layer, [id]) =>
    encodeItem(page.layers.find((l) => l.id === layer)!.items.find((i) => i.id === id)!),
  );
}

test("one dot among 3,025 strokes on two illustrated editions carries no earlier payload", async () => {
  const page: Page = {
    ...densePage(),
    background: { kind: "document", revisions: [illustrated(), illustrated("two")] },
  };
  const dot = createStroke("dot", highlight.brush, [{ x: 10, y: 20 }]);
  const next = appendStroke(page, "notes", dot);
  const patch = delta(page, next);
  assert.deepEqual(patch, {
    formatVersion: 2,
    layers: [{ id: "notes", insert: [[3000, "dot"]], put: [encodeItem(dot)] }],
  });
  const { manifest } = await fixture({ title: "Testing", page });
  const saved = resolvePatch(page.id, "second", manifest, patch, () => undefined);
  assert.equal(saved.changed.length, 1);
  assert.equal(saved.manifest.page.background.length, 2);
  assert.equal(saved.manifest.page.layers[0]!.items.length, 3001);
});
test("a creation, insert, reorder, edit and erase each produce the exact intended document", async () => {
  const page = mixedPage();
  const initial = resolvePatch(page.id, "one", null, delta(null, page), () => undefined);
  const expected = await fixture({ page, title: "Testing" }, "one");
  assert.deepEqual(initial.manifest, expected.manifest);
  const added = appendStroke(page, "notes", highlight);
  const reversed = updateLayer(added, "notes", (l) => ({ ...l, items: l.items.toReversed() }));
  const edited = updateLayer(reversed, "notes", (l) => ({
    ...l,
    items: [{ ...highlight, brush: { ...highlight.brush, width: 16 } }, l.items[1]!],
  }));
  const erased = eraseStrokes(edited, "notes", new Set(["line"]));
  let previous = page;
  for (const next of [added, reversed, edited, erased]) {
    const { manifest, payloads } = await fixture({ page: previous, title: "Testing" }, "one");
    const result = resolvePatch(page.id, "two", manifest, delta(previous, next), () => undefined);
    const byKey = new Map<string, StoredItem>();
    for (const [layer, item] of [...payloads, ...result.changed])
      byKey.set(layer + "-" + item.id, item);
    const restored = materialise(
      result.manifest,
      result.manifest.page.layers.flatMap((l) =>
        l.items.map(([id]): [string, StoredItem] => [l.id, byKey.get(l.id + "-" + id)!]),
      ),
      [],
    );
    assert.deepEqual(
      structuredClone(encodePage(restored, encodeItem)),
      encodePage({ page: next, title: "Testing" }, encodeItem),
    );
    previous = next;
  }
});
test("append preserves existing references and rejects ambiguity or a substituted base", async () => {
  const page: Page = {
    ...mixedPage(),
    background: { kind: "document", revisions: [illustrated()] },
  };
  const next = appendRevision(page, illustrated("two"));
  const base = await fixture({ page, title: "Testing" }, "one");
  const full = await fixture({ page: next, title: "Testing" }, "one");
  const patch = { ...delta(page, next), append: [full.manifest.page.background[1]!] };
  const saved = resolvePatch(page.id, "two", base.manifest, patch, () => undefined);
  assert.equal(saved.changed.length, 0);
  assert.deepEqual(saved.manifest.page.background, [
    base.manifest.page.background[0],
    ...patch.append,
  ]);
  assert.throws(() => resolvePatch("different", "two", base.manifest, patch, () => undefined));
  for (const change of [
    { order: ["missing"] },
    { put: [encodeItem(highlight), encodeItem(highlight)] },
    { remove: ["missing"] },
    { insert: [[0, "line"] as [number, string]] },
    { order: [] },
  ]) {
    assert.throws(() =>
      resolvePatch(
        page.id,
        "two",
        base.manifest,
        { formatVersion: 2, layers: [{ id: "notes", ...change }] },
        () => undefined,
      ),
    );
  }
});
