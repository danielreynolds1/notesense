import type { DocumentRevision } from "../../src/model/background";
import { attachItems } from "../../src/model/itemEdits";
import { appendRevision, createPage, updateLayer } from "../../src/model/page";
import { cell, revision } from "./background";
import { labelA, sketch } from "./sketches";
import htmlReport from "./bearing-vibration.html?raw";

export function illustrated(id = "one"): DocumentRevision {
  const first = revision(id, [cell(30, 100, 120)]);
  const binary = atob(htmlReport.match(/base64,([^"]+)/)![1]!);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return {
    ...first,
    source: { ...first.source, bytes: new TextEncoder().encode(htmlReport) },
    layout: {
      ...first.layout,
      drawings: [
        {
          kind: "image",
          asset: "chart",
          alt: "Bearing velocity in mm/s over 100 s, peaking at 60 s",
          bounds: { left: 0, top: 10, right: 120, bottom: 82 },
        },
        {
          kind: "run",
          size: 16,
          text: "A",
          colour: "#123456",
          bounds: { left: 0, top: 90, right: 12, bottom: 112 },
          glyphs: [[0, 0, 105]],
        },
      ],
      outlines: [[["M", 0, 0], ["L", 1, 1], ["Z"]]],
    },
    assets: [{ id: "chart", width: 120, height: 72, bytes }],
  };
}

export function documentPage(id = "page") {
  const page = updateLayer(createPage(id, "notes", illustrated()), "notes", (l) => ({
    ...l,
    items: [labelA, sketch],
  }));
  const attached = attachItems(
    page,
    "notes",
    new Set([labelA.id, sketch.id]),
    "one",
    "bearing-rms",
  );
  return appendRevision(
    appendRevision(attached, revision("two", [cell(0, 400, 200)])),
    revision("three"),
  );
}
