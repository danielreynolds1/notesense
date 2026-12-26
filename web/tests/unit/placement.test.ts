import { expect, test } from "vitest";
import { createStroke } from "../../src/model/ink";
import { cell, revision } from "../fixtures/background";
import { trace100, trace200 } from "../fixtures/editions";
import { labelA, sketch } from "../fixtures/sketches";
import { frame, regions, placeItem } from "../../src/model/placement";
import type { DocumentBackground } from "../../src/model/background";
import { attachItems, editBox, moveItems, resizeItem } from "../../src/model/itemEdits";
import type { Page } from "../../src/model/page";

const a = cell(100, 100, 200);
const b = cell(300, 300, 400);
const stroke = createStroke("s", sketch.brush, [
  { x: 125, y: 190 },
  { x: 175, y: 210 },
]);
const box = { ...labelA, bounds: { left: 200, top: 230, right: 300, bottom: 270 } };
const outside = { ...box, id: "margin", bounds: { left: 300, top: 30, right: 400, bottom: 70 } };

test("translate each item's centre with no change to dimensions or brush", () => {
  expect(placeItem(stroke, a.bounds, b.bounds)).toEqual({
    ...stroke,
    points: [
      { x: 375, y: 490 },
      { x: 425, y: 510 },
    ],
    bounds: { left: 373, right: 427, top: 488, bottom: 512 },
  });
  expect(placeItem(box, a.bounds, b.bounds)).toEqual({
    ...box,
    bounds: { left: 550, top: 580, right: 650, bottom: 620 },
  });
  expect(placeItem(outside, a.bounds, b.bounds)).toEqual({
    ...outside,
    bounds: { left: 750, top: 180, right: 850, bottom: 220 },
  });
  expect(placeItem(stroke, a.bounds, a.bounds)).toBe(stroke);
  expect(() => placeItem(stroke, cell(0, 0, 0).bounds, b.bounds)).toThrow(RangeError);
});

test("a circle stays 60% across and 25% down a corrected trace, even when the time range doubles", () => {
  const circle = createStroke("peak", sketch.brush, [
    { x: 410, y: 100 },
    { x: 407, y: 107 },
    { x: 400, y: 110 },
    { x: 393, y: 107 },
    { x: 390, y: 100 },
    { x: 393, y: 93 },
    { x: 400, y: 90 },
    { x: 407, y: 93 },
    { x: 410, y: 100 },
  ]);
  const background: DocumentBackground = {
    kind: "document",
    revisions: [trace100, trace200, revision("omitted"), { ...trace100, id: "restored" }],
  };
  const mark = { ...circle, binding: { key: "vibration-trace", reference: trace100.id } };
  const corrected = frame(background, trace200.id)!.resolve(mark);
  expect(corrected.missing).toBe(false);
  const { left, right, top, bottom } = corrected.item.bounds;
  expect([(left + right) / 2, (top + bottom) / 2]).toEqual([680, 200]);
  expect(corrected.item).toEqual({
    ...mark,
    bounds: { left: 668, top: 188, right: 692, bottom: 212 },
    points: circle.points.map(({ x, y }) => ({ x: x + 280, y: y + 100 })),
  });
  expect(frame(background, "omitted")!.resolve(mark)).toEqual({ ...corrected, missing: true });
  expect(frame(background, "restored")!.resolve(mark)).toMatchObject({
    item: mark,
    missing: false,
  });
  expect(frame(background, trace100.id)!.resolve(mark).item).toBe(mark);
  for (const { id } of background.revisions) {
    expect(frame(background, id)!.resolve(circle)).toEqual({ item: circle, missing: false });
  }
});

const bindings = { key: "bearing-rms", reference: "one" };
const ink = { ...stroke, binding: bindings };
const background: DocumentBackground = {
  kind: "document",
  revisions: [
    revision("zero"),
    revision("one", [a]),
    revision("two", [b]),
    revision("three", [cell(0, 0, 50, "Bearing-RMS")]),
    revision("four"),
    revision("five", [cell(0, 0, 100)]),
  ],
};
test("missing means no current match, independently of browsing order or other pages", () => {
  const here = (id: string) => frame(background, id)?.resolve(ink);
  expect(here("one")?.item).toBe(ink);
  const moved = placeItem(ink, a.bounds, b.bounds);
  expect(here("three")).toEqual({
    item: moved,
    binding: { key: "bearing-rms", reference: "two" },
    missing: true,
  });
  expect(here("four")).toEqual(here("three"));
  expect(here("two")).toMatchObject({ item: moved, missing: false });
  expect(here("zero")).toEqual({ item: ink, binding: bindings, missing: true });
  expect(here("five")).toMatchObject({ missing: false, item: { bounds: { top: 38, bottom: 62 } } });
  expect(frame(background, "four")?.resolve(stroke)).toEqual({ item: stroke, missing: false });
  const other = { kind: "document", revisions: [revision("one", [b]), revision("three")] } as const;
  expect(frame(other, "three")?.resolve(ink).item).toBe(ink);
  for (let i = 0; i < 25; i++) {
    expect(here("four")?.item).toEqual(moved);
    expect(here("one")?.item).toBe(ink);
  }
});
test("invalid references are distinct from ordinary missing matches", () => {
  expect([...regions(revision("bad", [a, b, cell(0, 0, 0, "bad"), cell(0, 0, 12, " ")]))]).toEqual(
    [],
  );
  expect(() =>
    frame(background, "two")?.resolve({ ...ink, binding: { key: "absent", reference: "one" } }),
  ).toThrow(/reference/);
});
const page: Page = {
  id: "p",
  background,
  layers: [
    { id: "notes", name: "Notes", locked: false, visible: true, items: [stroke, box, outside] },
  ],
};
const ids = new Set([stroke.id, box.id]);
const attached = attachItems(page, "notes", ids, "one", "bearing-rms");
const at = (p: Page, id: string) =>
  p.layers[0]?.items.map((i) => frame(p.background, id)?.resolve(i).item);

test("rebase a change in a missing edition and detach where the user sees the item", () => {
  expect(at(attached, "one")?.map((i) => i?.bounds)).toEqual(
    at(page, "one")?.map((i) => i?.bounds),
  );
  expect(attachItems(attached, "notes", ids, "two", "bearing-rms")).toBe(attached);
  const moved = moveItems(attached, "notes", ids, { x: 40, y: -0.5 }, "three");
  expect(at(moved, "three")?.[1]?.bounds).toEqual({
    left: 590,
    top: 579.5,
    right: 690,
    bottom: 619.5,
  });
  expect(at(moved, "one")?.[1]?.bounds.left).toBe(220);
  expect(at(moved, "one")?.[1]?.bounds.top).toBe(229.75);
  expect(at(moved, "four")?.[1]?.binding).toEqual({ key: "bearing-rms", reference: "two" });
  const reassigned = attachItems(moved, "notes", ids, "three", "Bearing-RMS");
  expect(at(reassigned, "three")?.[1]?.bounds).toEqual(at(moved, "three")?.[1]?.bounds);
  expect(at(reassigned, "three")?.[0]?.binding?.key).toBe("Bearing-RMS");
  const detached = attachItems(moved, "notes", new Set([...ids, outside.id]), "four", null);
  expect(at(detached, "one")?.[0]?.bounds).toEqual(at(moved, "four")?.[0]?.bounds);
  expect(at(detached, "one")?.[0]?.binding).toBeUndefined();
  expect(at(detached, "one")?.[2]).toBe(outside);
});
test("stale targets, invalid geometry and partial selections leave the page alone", () => {
  expect(attachItems(page, "notes", new Set([...ids, "deleted"]), "one", "bearing-rms")).toBe(page);
  expect(attachItems(page, "notes", ids, "lost", "bearing-rms")).toBe(page);
  expect(attachItems(page, "notes", ids, "three", "bearing-rms")).toBe(page);
  expect(moveItems(attached, "notes", ids, { x: Number.MAX_VALUE, y: 0 }, "one")).toBe(attached);
  expect(moveItems(attached, "notes", ids, { x: 5, y: 0 }, "deleted")).toBe(attached);
});
test("reflow and width changes keep the displayed top left and use the new centre", () => {
  const shown = at(attached, "two")?.[1];
  const saved = attached.layers[0]?.items[1];
  if (shown?.kind !== "text" || saved?.kind !== "text") throw Error();
  const view = frame(background, "two");
  expect(editBox(saved, shown, view)).toBe(saved);
  const taller = editBox(saved, { ...shown, bounds: { ...shown.bounds, bottom: 660 } }, view);
  expect(taller.bounds.top).toBe(580);
  expect(taller.binding?.reference).toBe("two");
  expect(frame(background, "one")?.resolve(taller).item.bounds.top).toBe(220);
  const wider = resizeItem(
    attached,
    "notes",
    { ...shown, bounds: { ...shown.bounds, right: 750 } },
    "two",
  );
  expect(at(wider, "two")?.[1]?.bounds.left).toBe(550);
  expect(at(wider, "one")?.[1]?.bounds.left).toBe(175);
});

test("the separate strokes of a word spread out when the measurement cell doubles in width", () => {
  const strokes = [150, 160].map((x) =>
    createStroke(String(x), sketch.brush, [
      { x, y: 180 },
      { x, y: 220 },
    ]),
  );
  const moved = strokes.map((s) => placeItem(s, a.bounds, b.bounds));
  expect(moved[1]!.bounds.left - moved[0]!.bounds.left).toBe(20);
  for (const s of moved) expect(s.bounds.right - s.bounds.left).toBe(sketch.brush.width);
});
