import { expect, test, vi } from "vitest";
import { prepareContent } from "../../src/importer/prepare";
import { imageSize, resolveImages } from "../../src/importer/images";
import { Content } from "../../src/importer/content";
import { pngSize } from "../../src/model/illustration";
import markdownReport from "../fixtures/bearing-vibration.md?raw";
import htmlReport from "../fixtures/bearing-vibration.html?raw";

const input = (s: string, format: "html" | "markdown" = "html") => ({
  name: "Analysis",
  format,
  bytes: new TextEncoder().encode(s),
});
const png = htmlReport.match(/data:image\/png;base64,[^"]+/)?.[0] ?? "";
const jpg = markdownReport.match(/data:image\/jpeg;base64,[^)]+/)?.[0] ?? "";
function alter(change: (view: DataView) => void) {
  const bytes = Uint8Array.from(atob(png.split(",")[1] ?? ""), (x) => x.charCodeAt(0));
  change(new DataView(bytes.buffer));
  return "data:image/png;base64," + btoa(String.fromCharCode(...bytes));
}

test("both formats yield only decoded static page-owned PNGs", async () => {
  for (const source of [input(htmlReport), input(markdownReport, "markdown")]) {
    const { assets, content } = await prepareContent(source);
    expect(assets).toHaveLength(1);
    expect(pngSize(assets[0]!.bytes)).toEqual(
      source.format === "html" ? { width: 120, height: 72 } : { width: 800, height: 240 },
    );
    expect(content.images).toEqual([]);
    expect(content.warnings.join()).not.toMatch(/placeholder/);
  }
});
test("malformed, active, external and oversized resources retain a fixed diagnostic area", async () => {
  const content = new Content();
  const nodes = [
    "https://example.invalid/blocked.png",
    "./blocked.png",
    "file:///blocked.png",
    "data:image/png;base64,foo!",
    png.replace("png", "jpeg"),
    jpg.replace("jpeg", "png"),
    alter((v) => v.setUint32(37, 0x6163544c)),
    alter((v) => v.setUint32(16, 50000)),
    alter((v) => v.setUint32(41, 0)),
    alter((v) => v.setUint32(v.byteLength - 4, 0)),
    "data:image/svg+xml;base64,PHN2Zy8+",
  ].map((source) => content.image(source, "Missing vibration graph", { width: { px: 200 } }));
  const spy = vi.spyOn(globalThis, "createImageBitmap");
  try {
    expect(await resolveImages(content)).toEqual([]);
    expect(spy).not.toHaveBeenCalled();
    expect(content.warnings).toHaveLength(nodes.length);
    for (const n of nodes) {
      expect(n.text).toBe("Missing vibration graph");
      expect(imageSize(n, 500)).toEqual({ width: 200, height: 96 });
      expect(imageSize(n, 100)).toEqual({ width: 100, height: 48 });
    }
    expect(
      performance.getEntriesByType("resource").some((r) => r.name.includes("blocked.png")),
    ).toBe(false);
  } finally {
    spy.mockRestore();
  }
});
test("cap total pixel work before attempting any extra decode", async () => {
  const content = new Content();
  const large = alter((v) => {
    v.setUint32(16, 4000);
    v.setUint32(20, 4000);
    // CRC-32 of the fixture's IHDR with its two dimensions set to 4000.
    v.setUint32(29, 0xee7fe302);
  });
  content.image(large, "first");
  content.image(large, "second");
  content.image(png, "third");
  const spy = vi.spyOn(globalThis, "createImageBitmap").mockRejectedValue(new Error());
  try {
    expect(await resolveImages(content)).toEqual([]);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(content.warnings.at(-1)).toContain("32 million");
  } finally {
    spy.mockRestore();
  }
});
