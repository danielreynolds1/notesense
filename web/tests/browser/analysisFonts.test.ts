import { expect, test } from "vitest";
import { font } from "../../src/importer/fonts";

test("every bundled report font shapes labels with vector outlines", () => {
  for (const face of ["regular", "bold", "italic", "boldItalic", "mono"] as const) {
    const loaded = font(face);
    const run = loaded.layout("Sensor A");
    expect(run.advanceWidth).toBeGreaterThan(loaded.unitsPerEm);
    expect(run.glyphs[0]?.path.commands.length).toBeGreaterThan(2);
  }
});
