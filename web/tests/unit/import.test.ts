import { expect, test, vi } from "vitest";
import { formatOf, maxSourceBytes, prepareDocument } from "../../src/importer/client";
import { readSource } from "../../src/importer/read";
import htmlReport from "../fixtures/bearing-vibration.html?raw";
import { htmlContent } from "../../src/importer/html";
import { words, type Block } from "../../src/importer/content";
import markdownReport from "../fixtures/bearing-vibration.md?raw";
import { markdownContent } from "../../src/importer/markdown";
import guide from "../../README.md?raw";

const input = (s: string) =>
  ({ format: "html", name: "a.html", bytes: new TextEncoder().encode(s) }) as const;
test("only supported extensions and bounded UTF-8 source trees", () => {
  for (const name of ["a.htm", "B.HTML"]) expect(formatOf(name)).toBe("html");
  for (const name of ["a.md", "B.Markdown"]) expect(formatOf(name)).toBe("markdown");
  expect(() => formatOf("a.html.pdf")).toThrow(/HTML/);
  for (const bytes of [new Uint8Array(), new Uint8Array([255]), new Uint8Array(maxSourceBytes + 1)])
    expect(() => readSource({ ...input(""), bytes })).toThrow();
  for (const s of ["  ", "a\0b", "<div>".repeat(65), "<br>".repeat(50001)])
    expect(() => readSource(input(s))).toThrow();
  expect(readSource(input("<p>café")).format).toBe("html");
  expect(readSource({ ...input("# café"), format: "markdown" }).format).toBe("markdown");
});

test("isolated attempts dispose their worker on cancellation, failure and retry", async () => {
  const source = input("<p>A</p>");
  const worker = {
    postMessage: vi.fn(),
    terminate: vi.fn(),
    onerror: () => {},
    onmessage: (_event: unknown) => {},
  };
  const start = () => worker as unknown as Worker;
  const c = new AbortController();
  const first = prepareDocument(source, c.signal, start);
  c.abort();
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  await expect(prepareDocument(source, c.signal, start)).rejects.toMatchObject({
    name: "AbortError",
  });
  const retry = prepareDocument(source, new AbortController().signal, start);
  worker.onerror();
  await expect(retry).rejects.toThrow(/failed/);
  const next = prepareDocument(source, new AbortController().signal, start);
  worker.onmessage({ data: { error: "Missing report" } });
  await expect(next).rejects.toThrow("Missing report");
  expect(worker.terminate).toHaveBeenCalledTimes(3);
  expect(worker.postMessage).toHaveBeenCalledTimes(3);
  expect(source).toEqual(input("<p>A</p>"));
});

function html(s: string) {
  const tree = readSource(input(s));
  if (tree.format !== "html") throw Error();
  return htmlContent(tree.root);
}
function all(nodes: Block[]): Block[] {
  return nodes.flatMap((node) => [node, ...all(node.children)]);
}
test("the HTML analysis retains the graph, measurement table, empty cell and formatting", () => {
  const report = html(htmlReport);
  const blocks = all(report.blocks);
  expect(report.title).toBe("Bearing vibration");
  expect(report.warnings).toEqual([]);
  expect(report.images).toHaveLength(1);
  expect(report.images[0]?.source.startsWith("data:image/png;base64,")).toBe(true);
  expect(report.images[0]?.node.key).toBe("vibration-trace");
  expect(report.images[0]?.node.style).toEqual({ width: { px: 120 }, height: 72 });
  expect(blocks.filter((x) => x.marker).map((x) => x.marker)).toEqual(["2.", "3."]);
  const cells = blocks.filter((x) => x.kind === "cell");
  expect(cells[0]?.style.width).toEqual({ percent: 40 });
  expect(cells[1]?.style).toMatchObject({
    width: { percent: 60 },
    fill: "#deefff",
    align: "center",
  });
  expect(cells[1]?.children.filter((n) => n.style.bold).map(words)).toEqual(["RMS velocity"]);
  expect(words(cells[1]!)).toContain("Drive end 2.8 mm/s");
  expect(cells[3]).toMatchObject({ key: "bearing-rms", style: { height: 120 }, children: [] });
  expect(words(cells[2]!).trim()).toBe("The peak vibration occurred at 60 s.");
  expect(blocks.filter((n) => n.style.italic).map(words)).toContain("peak vibration");
});
test("keep nested flow including breaks, reject broken grids, diagnose discarded placement", () => {
  const c = html(
    '<div style="position:absolute;top:25px"><p data-id="h" style="font-size:12pt">A<br><br>B</p><table><tr><td><table><tr><td>1</td></tr></table></td></tr></table></div>',
  );
  expect(c.warnings.join(" ")).toMatch(/normal text flow/);
  const blocks = all(c.blocks);
  expect(blocks.filter((b) => b.kind === "table")).toHaveLength(2);
  expect(blocks.filter((b) => b.kind === "break")).toHaveLength(2);
  expect(blocks.find((b) => b.key === "h")?.style).toEqual({ size: 16 });
  expect(() => html('<table><tr><td colspan="2">ab</td></tr></table>')).toThrow(/merged/);
  expect(() => html("<table><tr><td>a<td>b<tr><td>x</table>")).toThrow(/rectangular/);
  expect(() => html("<script>x</script>")).toThrow(/displayable/);
});

function md(s: string) {
  const tree = readSource({ ...input(s), format: "markdown" });
  if (tree.format !== "markdown") throw Error();
  return markdownContent(tree.root);
}
test("the corrected Markdown report marks the same graph and measurement as the HTML report", () => {
  const source = md(markdownReport);
  const nodes = all(source.blocks);
  const keys = (blocks: Block[]) => blocks.flatMap((n) => n.key ?? []);
  expect(keys(nodes)).toEqual(["vibration-trace", "bearing-rms"]);
  expect(keys(all(html(htmlReport).blocks))).toEqual(keys(nodes));
  expect(source.title).toBe("Bearing vibration review");
  const graph = nodes.find((n) => n.key === "vibration-trace")!;
  expect(graph.kind).toBe("image");
  expect(graph).toBe(source.images[0]!.node);
  const measurement = nodes.find((n) => n.key === "bearing-rms")!;
  expect(measurement.kind).toBe("paragraph");
  expect(words(measurement)).toBe("The peak vibration occurred at 120 s.");
  expect(nodes.filter((n) => n.style.italic).map(words)).toContain("peak vibration");
  expect(nodes.some((n) => n.kind === "table")).toBe(true);
  expect(nodes.some((n) => n.marker === "2.")).toBe(true);
  expect(nodes.filter((n) => n.kind === "quote").map(words)).toEqual([
    "Both channels use the same velocity units.",
  ]);
  expect(nodes.filter((n) => n.style.mono).map(words)).toContain("<b>Sensor A</b>");
  expect(nodes.map(words)).toContain("<span>Drive-end mount</span>");
  expect(source.images).toHaveLength(1);
  expect(source.images[0]?.source.startsWith("data:image/jpeg;base64,")).toBe(true);
  expect(JSON.stringify(source.blocks)).not.toContain("example.invalid");
  expect(source.warnings.join(" ")).toMatch(/Raw HTML/);
});
test("markers outside literals need one adjacent target and an unambiguous key", () => {
  const source = md(
    "{#A}\nAlpha\n\n{#A}\nBeta\n\n{#a}\n# Lowercase\n\n{#lost}\n\nGap\n\n\\{#escaped}\nkeep\n\n~~~\n{#code}\n~~~\n\n<div>\n{#raw}\n</div>\n\n{#tail}",
  );
  expect(all(source.blocks).flatMap((n) => n.key ?? [])).toEqual(["a"]);
  expect(source.blocks.map(words).join(" ")).toContain("{#escaped}");
  expect(source.blocks.map(words).join(" ")).toContain("{#code}");
  expect(source.warnings.join(" ")).toMatch(/Duplicate anchor/);
  expect(source.warnings.join(" ")).toMatch(/lost/);
  expect(source.warnings.join(" ")).toMatch(/tail/);
  const h = html(
    '<p data-id="A">1</p><p data-id="A">2</p><div data-id="a">3</div><span data-id="Y">?</span><p data-id=" ">.</p>',
  );
  expect(all(h.blocks).flatMap((n) => n.key ?? [])).toEqual(["a"]);
  expect(h.warnings).toHaveLength(3);
});
test.each([
  "# Heading",
  "- List",
  "> Quote",
  "| a |\n|---|\n| b |",
  "![alt](local.png)",
  "Hello *world*",
])("mark a block without consuming its text %s", (value) => {
  const result = md("{#item}\n" + value);
  expect(result.blocks[0]?.key).toBe("item");
  expect(result.blocks.map(words).join(" ")).not.toContain("{#");
});

test("the two documented minimal examples declare one compatible region without diagnostics", () => {
  const section = guide.split("## Local document formats")[1]!.split("\n## ")[0]!;
  const examples = section.split("\x60\x60\x60");
  for (const result of [html(examples[1]!.slice(4)), md(examples[3]!.slice(8))]) {
    expect(all(result.blocks).flatMap((n) => n.key ?? [])).toEqual(["bearing-rms"]);
    expect(result.warnings).toEqual([]);
  }
});
