import { expect, test } from "vitest";
import { toggleLayer } from "../../src/model/page";
import { frame } from "../../src/model/placement";
import { decodePage, encodePage, encodeItem } from "../../src/storage/document";
import { documentPage, illustrated } from "../fixtures/documentPage";

const named = { title: "Bearing vibration", page: toggleLayer(documentPage(), "notes") };
const full = encodePage(named, encodeItem);
test("format 2 preserves hidden items once, complete editions, original bytes and fallback", () => {
  expect(full.formatVersion).toBe(2);
  const opened = decodePage(structuredClone(full));
  expect(opened).toEqual(named);
  const { page } = opened;
  expect(page.layers[0]!.visible).toBe(false);
  expect(page.layers[0]!.items).toHaveLength(2);
  const box = page.layers[0]!.items[0]!;
  const displayed = frame(page.background, "three")!.resolve(box);
  expect(displayed.missing).toBe(true);
  expect(displayed.item.bounds).toEqual(frame(page.background, "two")!.resolve(box).item.bounds);
  expect(encodePage(opened, encodeItem)).toEqual(full);
});
test("reject replacement records, lossy conversions and unsafe drawing instructions", () => {
  const r = illustrated();
  const narrow = { left: -Number.MIN_VALUE, right: Number.MIN_VALUE, top: 0, bottom: 32 };
  const decode = (editions: unknown[]) =>
    decodePage({
      ...full,
      page: { ...full.page, background: { kind: "document", revisions: editions } },
    });
  for (const unsafe of [
    [],
    [r, r],
    [{ ...r, extra: true }],
    [{ ...r, source: { ...r.source, extra: true } }],
    [{ ...r, assets: [] }],
    [{ ...r, assets: [{ ...r.assets[0], bytes: new Uint8Array([1, 2]) }] }],
    [{ ...r, layout: { ...r.layout, version: 2 } }],
    [
      {
        ...r,
        layout: {
          ...r.layout,
          bounds: narrow,
          drawings: [{ ...r.layout.drawings[0], bounds: narrow }],
          regions: [{ key: "bearing-rms", bounds: narrow }],
        },
      },
    ],
    [{ ...r, layout: { ...r.layout, regions: [] } }],
    [{ ...r, layout: { ...r.layout, outlines: [[["url", 1, 2]]] } }],
    [{ ...r, layout: { ...r.layout, drawings: [{ kind: "html", bounds: r.layout.bounds }] } }],
    [
      {
        ...r,
        layout: {
          ...r.layout,
          drawings: [
            ...r.layout.drawings,
            { kind: "rect", bounds: r.layout.bounds, colour: "url(x)" },
          ],
        },
      },
    ],
    [
      {
        ...r,
        layout: {
          ...r.layout,
          drawings: [...r.layout.drawings, { ...r.layout.drawings[1], glyphs: [[5, 0, 0]] }],
        },
      },
    ],
  ])
    expect(() => decode(unsafe)).toThrow();
});
test("document, text and layout versions are independent and white pages cannot contain bindings", () => {
  const layer = full.page.layers[0]!,
    box = layer.items[0]!;
  const withBox = (b: unknown) => ({
    ...full,
    page: { ...full.page, layers: [{ ...layer, items: [b] }] },
  });
  expect(() => decodePage({ ...full, formatVersion: 1 })).toThrow(/different version/);
  expect(() => decodePage({ ...full, formatVersion: 3 })).toThrow(/different version/);
  expect(() =>
    decodePage({
      ...full,
      formatVersion: 1,
      page: { ...full.page, background: { kind: "white" } },
    }),
  ).toThrow(/different version/);
  expect(() => decodePage(withBox({ ...box, version: 2 }))).toThrow(/different version/);
  const stroke = layer.items[1]!;
  expect(() =>
    decodePage(withBox({ ...stroke, points: [{ x: Number.MAX_VALUE, y: 100 }] })),
  ).toThrow(/damaged/);
  expect(() =>
    decodePage(withBox({ ...box, binding: { key: "bearing-rms", reference: "missing" } })),
  ).toThrow(/damaged/);
  expect(() =>
    decodePage(withBox({ ...box, binding: { key: "bearing-rms", reference: "one", extra: true } })),
  ).toThrow(/different version/);
});
