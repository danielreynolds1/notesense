import type { DocumentRevision, Region } from "../../src/model/background";

export function revision(id: string, regions: readonly Region[] = []): DocumentRevision {
  const bounds = { left: -432, right: 432, top: 0, bottom: 1000 };
  return {
    id,
    source: {
      name: "Lesson.html",
      format: "html",
      bytes: new TextEncoder().encode("<p>Lesson</p>"),
    },
    layout: {
      version: 1,
      bounds,
      drawings: [{ kind: "rect", bounds, colour: "#ffffff" }],
      outlines: [],
      regions,
    },
    warnings: [],
    assets: [],
  };
}
export function cell(left: number, top: number, size: number, key = "Q2"): Region {
  return { key, bounds: { left, top, right: left + size, bottom: top + size } };
}
