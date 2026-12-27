import test from "node:test";
import assert from "node:assert/strict";
import { camera, point } from "../benchmark/camera.mjs";
import { bearingWithSetup } from "../fixtures/bearing.mjs";
import {
  add,
  api,
  bearing,
  browse,
  button,
  committed,
  convert,
  correction,
  launch,
  openReport,
  refresh,
  replaceText,
  search,
  write,
} from "./fixture.mjs";

const trace = "vibration-trace";
const revision = (page) => page.getByLabel("Background revision");
const layer = (page, id) => page.locator('[data-layer-id="' + id + '"]');
const display = async (page, revision) => {
  const response = await api(page, "/pages/vib/revisions/" + revision + "/resources/layout");
  assert.equal(response.status, 200);
  return { layout: response.body };
};
const region = (report, key = trace) => report.layout.regions.find((r) => r.key === key).bounds;
const view = async (page) => (await api(page, "/pages/vib")).body;
const path = (page, id) => page.locator('path[data-stroke-id="' + id + '"]');
const text = (page) => page.locator("[data-text-id]");
const authorLayers = async (page) => (await view(page)).layers;
const selected = (page, id) => layer(page, id).locator("button[aria-pressed]").click();
const close = (v, target, tolerance = 1) =>
  assert(Math.abs(v - target) <= tolerance, v + " expected near " + target);
const centre = ({ left, right, top, bottom }) => [
  left + 0.6 * (right - left),
  top + 0.5 * (bottom - top),
];

async function circle(page, cam, graph) {
  const [x, y] = centre(graph);
  const [cx, cy] = point(cam, x, y);
  const commit = await committed(page, async () => {
    await button(page, "Pen").click();
    await page.mouse.move(cx + 16, cy);
    await page.mouse.down();
    for (let n = 1; n <= 24; n++) {
      const angle = (n * Math.PI) / 12;
      await page.mouse.move(cx + 16 * Math.cos(angle), cy + 12 * Math.sin(angle));
    }
    await page.mouse.up();
  });
  return commit.edits[0].put[0][1].id;
}
async function markRow(page, cam, table, offset = 0) {
  const [x, y] = point(cam, ...centre(table));
  const commit = await committed(page, async () => {
    await button(page, "Pen").click();
    await page.mouse.move(x - 12, y + offset);
    await page.mouse.down();
    await page.mouse.move(x + 12, y + offset, { steps: 6 });
    await page.mouse.up();
  });
  return commit.edits[0].put[0][1].id;
}
async function attach(page, key = trace) {
  await button(page, "Attach to anchor").click();
  await page.getByLabel("Anchor target").selectOption(key);
  const saved = await committed(page, () => button(page, "Attach").click());
  const binding = saved.edits[0].put[0][1].binding;
  assert.deepEqual(binding, { key, reference: await revision(page).inputValue() });
  return saved.edits[0].put[0][1];
}
async function checkCircle(page, id, cam, graph, reference) {
  const visible = path(page, id);
  await visible.waitFor();
  assert.equal(await visible.count(), 1);
  const b = await visible.boundingBox();
  const [cx, cy] = reference
    ? [
        graph.left + reference.u * (graph.right - graph.left),
        graph.top + reference.v * (graph.bottom - graph.top),
      ]
    : centre(graph);
  const [x, y] = point(cam, cx, cy);
  close(b.x + b.width / 2, x);
  close(b.y + b.height / 2, y);
  const box = await visible.evaluate((el) => {
    const { x, y, width, height } = el.getBBox();
    return { x, y, width, height };
  });
  const u = (box.x + box.width / 2 - graph.left) / (graph.right - graph.left);
  const v = (box.y + box.height / 2 - graph.top) / (graph.bottom - graph.top);
  close(u, 0.6, 0.003);
  close(v, 0.5, 0.004);
  close(box.x + box.width / 2, cx, reference ? 0.005 : 0.6);
  close(box.y + box.height / 2, cy, reference ? 0.005 : 0.6);
  close(box.width, 32);
  close(box.height, 24);
  return { ...b, u, v };
}
for (const samFirst of [true, false])
  test(
    "VIB-17 independent observations with " +
      (samFirst ? "Sam" : "Mei") +
      " saving first, a fresh reader, Undo and Redo",
    async (t) => {
      const app = await launch(t);
      const { revision: originalId } = await app.install(await bearing());
      const sam = (await app.signed()).page,
        mei = (await app.signed("Mei")).page;
      await openReport(sam);
      await openReport(mei);
      const shared = (await add(sam)).edits[0].id;
      const tableLayer = (await add(mei)).edits[0].id;
      await refresh(sam);
      await refresh(mei);
      const original = await display(sam, originalId);
      const graph = region(original),
        table = region(original, "bearing-rms");
      const s = await camera(sam, 0, 256),
        m = await camera(mei, 0, 256);
      const draw = () => circle(sam, s, graph),
        underline = () => markRow(mei, m, table);
      const first = await (samFirst ? draw() : underline());
      const second = await (samFirst ? underline() : draw());
      const ring = samFirst ? first : second,
        row = samFirst ? second : first;
      const fresh = (await app.signed("Both")).page;
      await openReport(fresh);
      const f = await camera(fresh, 0, 256);
      await checkCircle(fresh, ring, f, graph);
      assert.equal(await path(fresh, row).count(), 1);
      const layers = await authorLayers(fresh);
      assert.equal(layers.length, 2);
      for (const [id, name, item] of [
        [shared, "Sam", ring],
        [tableLayer, "Mei", row],
      ]) {
        const layer = layers.find((l) => l.id === id);
        assert.equal(layer.audience, "shared");
        assert.equal(layer.author.name, name);
        assert.deepEqual(
          layer.items.map(([key]) => key),
          [item],
        );
      }
      await refresh(sam);
      const undo = await committed(sam, () => button(sam, "Undo").click());
      assert.deepEqual(undo.edits[0].remove, [ring]);
      await refresh(fresh);
      assert.equal(await path(fresh, ring).count(), 0);
      assert.equal(await path(fresh, row).count(), 1);
      const extra = await markRow(mei, m, table, 20);
      await refresh(sam);
      await committed(sam, () => button(sam, "Redo").click());
      await refresh(fresh);
      await checkCircle(fresh, ring, f, graph);
      assert.equal(await path(fresh, row).count(), 1);
      assert.equal(await path(fresh, extra).count(), 1);
      assert.equal(await fresh.locator("path[data-stroke-id]").count(), 3);
      assert(await button(sam, "Redo").isDisabled());
    },
  );

test("Sam and Mei revisit the earlier graph, edit a label, erase, then Undo at the same 60% position", async (t) => {
  const app = await launch(t);
  await app.install(await bearing());
  await app.publish(await correction());
  const sam = (await app.signed()).page,
    mei = (await app.signed("Mei")).page;
  await openReport(sam);
  await openReport(mei);
  const [v1, v2] = (await view(sam)).revisions.map((r) => r.id);
  assert.equal(await revision(sam).inputValue(), v2);
  const shared = await add(sam),
    id = shared.edits[0].id;
  const first = await display(sam, v1),
    second = await display(sam, v2);
  const current = region(second),
    prior = region(first);
  assert.equal(current.right - current.left, 800);
  assert.equal(prior.right - prior.left, 120);
  const s = await camera(sam, 0, 256);
  const ring = await circle(sam, s, current);
  const [cx, cy] = point(s, ...centre(current));
  await button(sam, "Select").click();
  await sam.mouse.click(cx + 16, cy);
  const attached = await attach(sam);
  assert.equal(attached.id, ring);
  const original = await checkCircle(sam, ring, s, current);
  const privateId = (await add(sam, "Only me")).edits[0].id;
  await write(sam, "Check the sensor mount", 0.32, 0.29);
  const label = await attach(sam);
  assert.match(
    await sam.getByRole("status", { name: "Writing destination" }).innerText(),
    /Sam · Only me/,
  );
  const position = await text(sam).boundingBox();
  await refresh(mei);
  const m = await camera(mei, 0, 256);
  await checkCircle(mei, ring, m, current);
  assert.equal(await text(mei).count(), 0);
  assert.equal(await layer(mei, privateId).count(), 0);
  const other = layer(mei, id);
  await other.getByRole("button", { name: /^Hide / }).click();
  assert.equal(await path(mei, ring).count(), 0);
  await checkCircle(sam, ring, s, current);
  await other.getByRole("button", { name: /^Show / }).click();
  await checkCircle(mei, ring, m, current);
  const before = await authorLayers(mei);
  const alleged = {
    ...shared,
    mutation: crypto.randomUUID(),
    edits: [{ kind: "remove", id, base: before[0].version }],
  };
  assert.equal((await api(mei, "/pages/vib/commits", alleged)).status, 404);
  assert.equal(
    (await api(mei, "/pages/vib/commits", { ...alleged, author: before[0].author.id })).status,
    400,
  );
  for (const [remove, put] of [
    [[ring], []],
    [[], [[0, { ...attached, points: attached.points.map((p) => ({ ...p, x: p.x + 10 })) }]]],
    [[], [[0, { ...attached, binding: { reference: v2, key: "bearing-rms" } }]]],
  ]) {
    const attempt = {
      ...alleged,
      mutation: crypto.randomUUID(),
      edits: [{ kind: "items", id, base: before[0].version, remove, put }],
    };
    assert.deepEqual(await api(mei, "/pages/vib/commits", attempt), {
      status: 404,
      body: { code: "missing" },
    });
  }
  assert.deepEqual(await authorLayers(mei), before);
  await revision(sam).selectOption(v1);
  await revision(mei).selectOption(v1);
  const old = await camera(sam, -320, 192);
  const oldBox = await checkCircle(sam, ring, old, prior, original);
  close(oldBox.width, original.width, 0.05);
  close(oldBox.height, original.height, 0.05);
  await checkCircle(mei, ring, await camera(mei, -320, 192), prior);
  assert.equal(await text(mei).count(), 0);
  assert.equal(await text(sam).textContent(), "Check the sensor mount");
  const box = await text(sam).boundingBox();
  const fraction = (area, cam, b) => {
    const [left, top] = point(cam, area.left, area.top);
    return [
      (b.x + b.width / 2 - left) / (area.right - area.left),
      (b.y + b.height / 2 - top) / (area.bottom - area.top),
    ];
  };
  const [u, v] = fraction(current, s, position),
    [x, y] = fraction(prior, old, box);
  close(u, x, 0.012);
  close(v, y, 0.02);
  close(box.width, position.width, 0.05);
  const edited = await replaceText(sam, "Check the upper mount");
  assert.equal(edited.edits[0].put[0][1].id, label.id);
  await selected(sam, id);
  await button(sam, "Eraser").click();
  const [left, top] = point(old, ...centre(prior));
  const removed = await committed(sam, () => sam.mouse.click(left + 16, top));
  assert.deepEqual(removed.edits[0].remove, [ring]);
  await refresh(mei);
  for (const page of [sam, mei]) {
    await revision(page).selectOption(v2);
    await camera(page, 0, 256);
    assert.equal(await path(page, ring).count(), 0);
  }
  assert.equal(await text(sam).textContent(), "Check the upper mount");
  assert.equal(await text(mei).count(), 0);
  const undo = await committed(sam, () => button(sam, "Undo").click());
  assert.deepEqual(undo.edits[0].put[0][1], attached);
  assert.equal(undo.edits[0].id, id);
  await refresh(mei);
  for (const [page, cam] of [
    [sam, s],
    [mei, m],
  ])
    await checkCircle(page, ring, cam, current);
  assert.equal(await text(sam).textContent(), "Check the upper mount");
  assert.equal(await text(mei).count(), 0);
  assert.deepEqual(
    (await authorLayers(mei)).map((l) => [l.author.name, l.audience, l.items.length]),
    [["Sam", "shared", 1]],
  );
  await browse(mei);
  assert.deepEqual(await search(mei, "upper mount"), []);
});

test("a missing private anchor affects only its author and two private hypotheses stay independent", async (t) => {
  const app = await launch(t);
  const upload = await convert(
    "original.html",
    bearingWithSetup() + '<p data-id="sensor-setup">Check before calibrating</p>',
  );
  const { revision: originalId } = await app.install(upload);
  const sam = (await app.signed()).page,
    mei = (await app.signed("Mei")).page;
  await openReport(sam);
  await openReport(mei);
  await add(sam);
  const cam = await camera(sam, 0, 256);
  const initial = await display(sam, originalId);
  assert.ok(region(initial, "sensor-setup"));
  const graph = region(initial);
  const ring = await circle(sam, cam, graph);
  const savedCentre = await checkCircle(sam, ring, cam, graph);
  const [x, y] = point(cam, ...centre(graph));
  await button(sam, "Select").click();
  await sam.mouse.click(x + 16, y);
  await attach(sam);
  await add(mei);
  const table = await camera(mei, 0, 256);
  await markRow(mei, table, region(initial, "bearing-rms"));
  await add(mei, "Only me");
  await write(mei, "Calibration reminder", 0.36, 0.28);
  const old = await revision(sam).inputValue();
  const { revision: latest } = await app.publish(await correction());
  const corrected = await display(sam, latest);
  await refresh(mei);
  await refresh(sam);
  await revision(mei).selectOption(latest);
  await revision(sam).selectOption(latest);
  await checkCircle(mei, ring, await camera(mei, 0, 256), region(corrected), savedCentre);
  await checkCircle(sam, ring, await camera(sam, 0, 256), region(corrected), savedCentre);
  assert.equal(await text(mei).textContent(), "Calibration reminder");
  assert.equal(await text(sam).count(), 0);
  const fit = async (page) => {
    await button(page, "Fit visible notes").click();
    return [
      await page.getByTitle("View centre").innerText(),
      await page.getByText(/^\d+(?:\.\d+)?%$/).innerText(),
    ];
  };
  const before = await fit(mei),
    original = await view(mei);
  await revision(sam).selectOption(old);
  const id = (await add(sam, "Only me")).edits[0].id;
  await camera(sam, 1536, 256);
  await write(sam, "Check the sensor mount", 0.36, 0.45);
  const note = await attach(sam, "sensor-setup");
  const start = await text(sam).boundingBox();
  await revision(sam).selectOption(latest);
  await camera(sam, 1536, 256);
  const warning = button(sam, "1 unanchored note");
  await warning.waitFor();
  const fallback = await text(sam).boundingBox();
  close(fallback.x, start.x);
  close(fallback.y, start.y);
  await warning.click();
  assert.match(await sam.getByRole("dialog").innerText(), /sensor-setup/);
  await button(sam, "Close warnings").click();
  const withPrivate = await fit(sam);
  await layer(sam, id)
    .getByRole("button", { name: /^Hide / })
    .click();
  assert.equal(await warning.count(), 0);
  assert.notDeepEqual(await fit(sam), withPrivate);
  await layer(sam, id)
    .getByRole("button", { name: /^Show / })
    .click();
  await warning.waitFor();
  await refresh(mei);
  assert.deepEqual(await fit(mei), before);
  assert.equal(await button(mei, /unanchored note/).count(), 0);
  assert.deepEqual(await view(mei), original);
  assert.equal(await mei.locator("[data-layer-id]").count(), 3);
  assert.equal(await sam.locator("[data-layer-id]").count(), 3);
  assert.equal((await api(mei, "/pages/vib/layers/" + id)).status, 404);
  const probe = await api(mei, "/pages/vib/items", {
    version: original.version,
    items: [[id, note.id]],
  });
  assert.deepEqual(probe, { status: 404, body: { code: "missing" } });
  await revision(sam).selectOption(old);
  assert.equal(await warning.count(), 0);
  await browse(mei);
  await browse(sam);
  assert.deepEqual(await search(mei, "Check the sensor mount"), []);
  assert.deepEqual(await search(sam, "Calibration reminder"), []);
  assert.equal((await search(sam, "Check the sensor mount")).length, 1);
  assert.equal((await search(mei, "Calibration reminder")).length, 1);
});
