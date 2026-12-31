import { expect, test } from "vitest";
import { prepareDocument } from "../../src/importer/client";
import type { Drawing } from "../../src/model/background";
import { decodeBackground } from "../../src/storage/background";
import markdownReport from "../fixtures/bearing-vibration.md?raw";
import htmlReport from "../fixtures/bearing-vibration.html?raw";
import alternateFont from "@fontsource/noto-sans-mono/files/noto-sans-mono-latin-400-normal.woff2?inline";

function read(text: string, format: "html" | "markdown" = "html") {
  return prepareDocument(
    { format, name: "bearing-vibration.html", bytes: new TextEncoder().encode(text) },
    new AbortController().signal,
  );
}
const runs = (drawings: readonly Drawing[]) => drawings.filter((d) => d.kind === "run");

test("a real worker freezes text positions, local outlines, emphasis and list numbering", async () => {
  const { revision, title } = await read(htmlReport);
  expect(title).toBe("Bearing vibration");
  expect(revision.warnings).toEqual([]);
  const data = revision.layout;
  const text = runs(data.drawings);
  expect(data.outlines.length).toBeLessThan(text.reduce((n, r) => n + r.glyphs.length, 0));
  expect(text.find((r) => r.text === "Bearing")?.size).toBe(32);
  expect(text.find((r) => r.text === "peak")?.bounds.left).toBeGreaterThan(-400);
  expect(text.find((r) => r.text === "2.")).toBeDefined();
  expect(text.find((r) => r.text === "3.")).toBeDefined();
  expect(data.drawings.some((d) => d.kind === "image" && d.asset !== null)).toBe(true);
  const copy = structuredClone(data);
  expect((await read(htmlReport)).revision.layout).toEqual(copy);
  const bold = (await read("<p>Test <b>Test</b> <i>Test</i></p>")).revision.layout;
  expect(
    new Set(
      runs(bold.drawings)
        .filter((r) => r.text === "Test")
        .map((r) => r.glyphs[0]?.[0]),
    ).size,
  ).toBe(3);
});
test("removing a surrounding link keeps its paragraphs, table, diagram and targets", async () => {
  const body = htmlReport.slice(htmlReport.indexOf("<h1>"));
  const { revision } = await read(
    '<p>Start</p><a href="https://example.invalid/"><span>' + body + "</span></a>",
  );
  expect(revision.warnings.join()).toMatch(/link/);
  expect(runs(revision.layout.drawings).some((run) => run.text === "peak")).toBe(true);
  expect(revision.layout.regions.map((r) => r.key)).toEqual(["vibration-trace", "bearing-rms"]);
  expect(revision.layout.drawings.some((d) => d.kind === "image" && d.asset)).toBe(true);
  expect(decodeBackground({ kind: "document", revisions: [revision] }, 2)).toBeDefined();
});

test("empty decorated blocks drop unusable regions and still yield a savable preview", async () => {
  const { revision } = await read(
    '<div data-id="gap" style="background:blue"></div><blockquote></blockquote><p>Measurement</p>',
  );
  expect(revision.warnings.join()).toMatch(/usable area.*gap/);
  expect(revision.layout.regions).toEqual([]);
  expect(revision.layout.drawings.map((d) => d.kind)).toEqual(["run"]);
  expect(decodeBackground({ kind: "document", revisions: [revision] }, 2)).toBeDefined();
});

test("Markdown blocks, replacement notices, long words and hard breaks", async () => {
  const { revision } = await read(markdownReport, "markdown");
  expect(revision.layout.regions.map((r) => r.key)).toEqual(["vibration-trace", "bearing-rms"]);
  const measurement = revision.layout.regions.find((r) => r.key === "bearing-rms")!.bounds;
  const peak = runs(revision.layout.drawings).find((r) => r.text === "peak")!.bounds;
  expect(peak.top).toBeGreaterThanOrEqual(measurement.top);
  expect(peak.bottom).toBeLessThanOrEqual(measurement.bottom);
  expect(revision.assets).toHaveLength(1);
  expect(revision.warnings.join(" ")).toContain("Raw HTML");
  const source =
    '<p style="font-family:Uninstalled;width:80px">ab<br><br>cd</p><p style="width:90px">extraordinarylongword</p><p>こんにちは</p>';
  const result = await read(source);
  const text = runs(result.revision.layout.drawings);
  expect(result.revision.warnings.join()).toMatch(/Substituted/);
  expect(result.revision.warnings.join()).toMatch(/cannot show/);
  expect(text[1]!.bounds.top - text[0]!.bounds.top).toBeGreaterThan(40);
  expect(new Set(text.slice(2).map((r) => r.bounds.top)).size).toBeGreaterThan(2);
});

test("fresh workers use only bundled faces and a saved layout needs no font lookup", async () => {
  const input = '<p style="font-family:Sample">Measure &amp; compare</p>';
  const first = await read(input);
  const saved = structuredClone(first.revision.layout);
  const installed = await new FontFace("Sample", "url(" + alternateFont + ")").load();
  document.fonts.add(installed);
  try {
    expect(document.fonts.check("16px Sample")).toBe(true);
    const next = await read(input);
    expect(next.revision.layout).toEqual(saved);
    expect(
      runs(saved.drawings)
        .map((r) => r.text)
        .join(""),
    ).toBe("Measure & compare");
  } finally {
    document.fonts.delete(installed);
  }
  expect(structuredClone(saved)).toEqual(first.revision.layout);
});
test("preserve cell allotments, empty cells and all nested anchor bounds", async () => {
  const fixture = (await read(htmlReport)).revision.layout;
  const blank = fixture.regions.find((r) => r.key === "bearing-rms")!.bounds;
  expect(blank.left).toBe(-80);
  expect(blank.right).toBe(400);
  expect(blank.bottom - blank.top).toBeCloseTo(120);
  const diagram = fixture.drawings.find((r) => r.kind === "image")!;
  expect(diagram.bounds.right - diagram.bounds.left).toBe(120);
  expect(diagram.bounds.bottom).toBeLessThan(blank.top);
  const nested = await read(
    '<table data-id="grid" width="600"><tr data-id="row"><td data-id="left" width="180"><p>First</p><table><tr><td data-id="inner">More</td></tr></table></td><td data-id="right"></td></tr></table>',
  );
  const byKey = new Map(nested.revision.layout.regions.map((r) => [r.key, r.bounds]));
  const grid = byKey.get("grid")!,
    left = byKey.get("left")!,
    right = byKey.get("right")!,
    inner = byKey.get("inner")!;
  expect(grid).toEqual(byKey.get("row"));
  expect(left.right - left.left).toBe(180);
  expect(right.right - right.left).toBe(420);
  expect(left.bottom).toBe(right.bottom);
  expect(inner.left).toBeGreaterThan(left.left);
  expect(inner.bottom).toBeLessThan(left.bottom);
});
test("widen within limits, reserve declared gaps and reject impossible or excessive layouts", async () => {
  const oversized = await read(
    '<img width="1300" height="800" data-id="diagram" src="./sensor.png"><p>After</p>',
  );
  expect(oversized.revision.layout.bounds.right).toBe(682);
  expect(oversized.revision.layout.regions[0]?.bounds.bottom).toBe(832);
  expect(runs(oversized.revision.layout.drawings)[0]?.bounds.top).toBe(832);
  const bad = await read(
    '<p style="width:-42px">Hello</p><table><tr><td width="60%">A</td><td width="60%">B</td></tr></table>',
  );
  expect(bad.revision.warnings.join()).toMatch(/unsupported/);
  expect(bad.revision.warnings.join()).toMatch(/proportionally/);
  await expect(read('<table><tr><td width="5">X</td><td>B</td></tr></table>')).rejects.toThrow(
    /width|narrow/,
  );
  await expect(read("<p>" + "a".repeat(200_001) + "</p>")).rejects.toThrow(/200,000/);
});
