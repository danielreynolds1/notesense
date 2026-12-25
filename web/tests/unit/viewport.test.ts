import { expect, test } from "vitest";
import {
  createViewport,
  fit,
  visibleRectangle,
  pan,
  project,
  reset,
  resize,
  unproject,
  zoom,
} from "../../src/model/viewport";

const initial = createViewport({ width: 800, height: 600 });

test("wheel steps preserve the page point at the cursor in both directions", () => {
  const anchor = { x: 600, y: 200 };
  const closer = zoom(initial, "in", anchor);
  expect(closer).toMatchObject({ zoom: 1.25, centre: { x: 40, y: -20 } });
  expect(project(closer, { x: 200, y: -100 })).toEqual(anchor);
  expect(zoom(closer, "out", anchor)).toEqual(initial);
  expect(zoom(initial, "in").centre).toBe(initial.centre);
});

test("anchored zoom keeps fractional positions and does not drift at the limits", () => {
  const start = { ...initial, centre: { x: -58.31, y: 0.72 }, zoom: 0.413 };
  const anchor = { x: 61.05, y: 320.375 };
  const fixed = unproject(start, anchor);
  for (const direction of ["in", "out"] as const) {
    let view = start;
    for (let step = 0; step < 20; step++) {
      view = zoom(view, direction, anchor);
      const cursor = project(view, fixed);
      expect(cursor.x).toBeCloseTo(anchor.x, 9);
      expect(cursor.y).toBeCloseTo(anchor.y, 9);
    }
    expect(zoom(view, direction, anchor)).toBe(view);
  }
});

test.each([0.25, 1, 1.75, 4])("projection round trips at scale %s", (scale) => {
  const view = { ...initial, zoom: scale, centre: { x: -530.4, y: 170.13 } };
  const point = { x: 19.75, y: -8.25 };
  const result = unproject(view, project(view, point));
  expect(result.x).toBeCloseTo(point.x, 10);
  expect(result.y).toBeCloseTo(point.y, 10);
  expect(project(view, view.centre)).toEqual({ x: 400, y: 300 });
});

test("a 200% drag crosses the origin and does not accumulate intermediate offsets", () => {
  const start = { ...initial, zoom: 2 };
  const halfway = pan(start, { x: 80, y: 40 });
  const end = pan(halfway, { x: 160, y: 80 }, start);
  expect(end.centre).toEqual({ x: -80, y: -40 });
  expect(end.zoom).toBe(2);
  expect(pan(end, { x: -320, y: -160 }).centre).toEqual({ x: 80, y: 40 });
  expect(pan(end, { x: 0, y: 0 }, start)).toEqual(start);
});

test("zoom and resize preserve the centre and scale both offsets", () => {
  const view = pan(initial, { x: -50, y: 20 });
  const larger = resize({ ...view, zoom: 2 }, { width: 1000, height: 800 });
  expect(larger.centre).toEqual({ x: 50, y: -20 });
  expect(project(larger, { x: 60, y: -20 })).toEqual({ x: 520, y: 400 });
  expect(resize(larger, { ...larger.size })).toBe(larger);
  expect(reset(larger)).toEqual(createViewport(larger.size));
  expect(reset(initial)).toBe(initial);
});

test("zoom cycles do not shift the view or lose precision", () => {
  const start = pan(initial, { x: 12.125, y: -15.375 });
  let current = start;
  for (let i = 0; i < 100; i++) current = zoom(zoom(current, "in"), "out");
  expect(current).toEqual(start);
  for (let i = 0; i < 30; i++) current = zoom(current, "in");
  expect(zoom(current, "in")).toBe(current);
  expect(Number.isFinite(current.zoom)).toBe(true);
  for (let i = 0; i < 30; i++) current = zoom(current, "out");
  expect(zoom(current, "out")).toBe(current);
  expect(current.zoom).toBeGreaterThan(0);
});

const bounds = { left: -300, top: -100, right: 100, bottom: 200 };

test("viewport bounds move through page space and shrink with zoom", () => {
  const view = { ...initial, centre: { x: -50, y: 45 }, zoom: 2 };
  expect(visibleRectangle(view)).toEqual({ left: -250, top: -105, right: 150, bottom: 195 });
});

test("fit centres the full bounds, leaving a margin on both axes", () => {
  const view = fit(pan(initial, { x: 1000, y: -500 }), bounds);
  expect(view.centre).toEqual({ x: -100, y: 50 });
  expect(view.zoom).toBeCloseTo(552 / 300);
  const visible = visibleRectangle(view);
  expect(visible.left).toBeLessThan(bounds.left);
  expect(visible.top).toBeLessThan(bounds.top);
  expect(visible.right).toBeGreaterThan(bounds.right);
  expect(visible.bottom).toBeGreaterThan(bounds.bottom);
  expect(fit(view, bounds)).toBe(view);
});

test("fit supports points, horizontal and vertical lines", () => {
  const point = { left: -6, right: -6, top: 20, bottom: 20 };
  const view = fit(zoom(initial, "out"), point);
  expect(view.centre).toEqual({ x: -6, y: 20 });
  expect(view.zoom).toBe(1);
  expect(fit(initial, { ...point, bottom: 220 }).zoom).toBeCloseTo(552 / 200);
  expect(fit(initial, { ...point, right: 194 }).zoom).toBeCloseTo(752 / 200);
});

test("fit waits for a measured surface and resets when the page has no visible marks", () => {
  const unmeasured = createViewport({ width: 0, height: 300 });
  expect(fit(unmeasured, bounds)).toBe(unmeasured);
  const tiny = resize(unmeasured, { width: 1, height: 1 });
  expect(fit(tiny, bounds).zoom).toBeGreaterThan(0);
  expect(fit(zoom(pan(initial, { x: 30, y: 20 }), "in"), null)).toEqual(initial);
});
