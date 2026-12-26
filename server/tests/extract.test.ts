import assert from "node:assert/strict";
import test from "node:test";
import { extract } from "../src/extract";
import { revision } from "../../web/tests/fixtures/background";
import { validateRevision } from "../../web/src/storage/background";
import type { DocumentRevision, Drawing, Layout } from "../../web/src/model/background";

function legacy(format: "html" | "markdown", text: string): DocumentRevision {
  const original = revision("old");
  const drawings: Drawing[] = ["Dol", "phi", "n", "Dol", "phin"].map((text, i) => ({
    kind: "run",
    text,
    bounds: { left: 0, right: 40, top: i * 18, bottom: i * 18 + 16 },
    size: 16,
    colour: "#000000",
    glyphs: [[0, 0, i * 18 + 12]],
  }));
  return {
    ...original,
    source: { name: "other", format, bytes: new TextEncoder().encode(text) },
    layout: { ...original.layout, drawings, outlines: [[]] },
  };
}

test("the isolated converter verifies frozen format 2 text and preserves logical breaks", async () => {
  for (const example of [
    legacy(
      "html",
      '<script>ignored()</script><p data-id="hidden">Dol<b>phin</b></p><table><tr><td>Dol</td><td>phin</td></tr></table>',
    ),
    legacy("markdown", "[Dol**phin**](https://never.invalid)\n\nDol  \nphin"),
  ]) {
    validateRevision(example);
    const before = structuredClone(example);
    assert.deepEqual(await extract(example), ["Dolphin", "Dol", "phin"]);
    assert.deepEqual(example, before);
    const layout = { ...example.layout, drawings: example.layout.drawings.slice(1) };
    await assert.rejects(extract({ ...example, layout }), { code: "invalid" });
    await assert.rejects(
      extract({ ...example, layout: { ...layout, version: 2 } as unknown as Layout }),
      { code: "unsupported" },
    );
  }
});
