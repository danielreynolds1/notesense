import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { launch } from "./fixture.mjs";
import { signIn } from "./reader.mjs";

test("v2 reader HTTP contract, including byte references, edits and failure envelopes", async (t) => {
  const app = await launch(t);
  await app.install();
  const { session, read } = await signIn(app);
  const { author, epoch } = session;
  const get = async (...args) => (await read(...args)).json();
  const page = "/pages/vib";
  const head = (await get("/pages")).rows[0];
  const { latest, editedAt, version } = head;
  assert.equal(typeof editedAt, "number");
  assert.ok(latest && version);
  assert.deepEqual(head, {
    analysis: "VIB-17",
    title: "Bearing vibration",
    id: "vib",
    latest,
    editedAt,
    version,
  });
  assert.deepEqual(await get("/search", { query: "  " }), { rows: [head], after: null });
  assert.deepEqual(await get("/search", { query: "BRATION" }), {
    rows: [{ ...head, field: "title", excerpt: head.title }],
    after: null,
  });
  const opened = await get(page);
  const rev = page + "/revisions/" + latest;
  const descriptor = await get(rev);
  assert.deepEqual(opened, { ...head, layers: [], revisions: [descriptor] });
  assert.equal(descriptor.ordinal, 1);
  assert.equal(descriptor.images.length, 2);
  assert.equal(descriptor.id, latest);
  for (const resource of [descriptor.layout, ...descriptor.images]) {
    const { rawPayload, headers } = await read(rev + "/resources/" + resource.id);
    assert.equal(headers.get("content-type"), "application/octet-stream");
    assert.equal(headers.get("content-disposition"), "attachment");
    assert.equal(createHash("sha256").update(rawPayload).digest("hex"), resource.digest);
    assert.equal(rawPayload.length, resource.bytes);
    if (resource === descriptor.layout) assert.equal(JSON.parse(rawPayload).version, 1);
    else assert.deepEqual([...rawPayload.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  }
  assert.deepEqual(await get(page + "?known=" + version), { unchanged: true });
  const { since } = await get("/changes");
  const id = author.id + "_layer";
  const create = {
    format: 2,
    epoch,
    mutation: "create",
    edits: [{ kind: "create", name: "Checks", audience: "shared", id }],
  };
  const path = page + "/commits";
  const added = await get(path, create);
  const base = added.versions[0][1];
  assert.deepEqual(added, { mutation: "create", versions: [[id, base]] });
  assert.deepEqual(await get(path, create), added);
  const item = {
    id: id + "_note",
    kind: "text",
    version: 1,
    bounds: { left: 10, top: 30, right: 140, bottom: 70 },
    doc: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          attrs: { align: "left" },
          content: [{ type: "text", text: "Dolphin" }],
        },
      ],
    },
  };
  const change = {
    format: 2,
    epoch,
    mutation: "append",
    edits: [{ kind: "items", id, base, remove: [], put: [[0, item]] }],
  };
  const current = (await get(path, change)).versions[0][1];
  const view = await get(page + "/refresh", { version, layers: [[id, base]] });
  const layer = await get(page + "/layers/" + id);
  assert.deepEqual(layer, {
    id,
    name: "Checks",
    audience: "shared",
    author,
    version: current,
    items: [[item.id, layer.items[0][1]]],
  });
  assert.deepEqual(view.layers, [layer]);
  assert.deepEqual(await get(page + "/items", { version: view.version, items: [[id, item.id]] }), [
    [id, item],
  ]);
  const changed = await get("/changes?since=" + encodeURIComponent(since));
  assert.deepEqual(changed.rows, [{ ...head, version: view.version, editedAt: view.editedAt }]);
  assert.equal(changed.more, false);
  assert.notEqual(changed.since, since);
  for (const [route, body, status, code, headers] of [
    [rev + "/resources/source", undefined, 404, "missing"],
    ["/pages/absent", undefined, 404, "missing"],
    ["/pages", undefined, 401, "sign_in", { "x-context": "old" }],
    ["/pages?after=bad", undefined, 409, "cursor"],
    ["/search", { query: "abc", owner: "x" }, 400, "unsupported"],
    ["/search", { query: 5 }, 400, "invalid"],
    ["/search", { query: "abc" }, 403, "forbidden", { "x-csrf": "bad" }],
    [path, { ...create, format: 1 }, 400, "unsupported"],
    [path, { ...change, mutation: "retry" }, 409, "stale"],
    [path, { ...change, mutation: "create" }, 409, "replay"],
    [path, { ...change, epoch: "old" }, 409, "epoch"],
  ])
    assert.deepEqual(await get(route, body, status, headers), { code });
  await read("/sign-out", {}, 204);
  assert.deepEqual(await get("/session"), { enabled: true, session: null });
});

test("HTTP service exits after normal shutdown or a failed startup probe", async (t) => {
  let address;
  const capture = (url) => (address = url);
  const app = await launch(t, { transport: capture });
  await app.stop();
  await assert.rejects(fetch(address + "/api/v2/health"));
  await assert.rejects(
    launch(t, {
      transport(url) {
        capture(url);
        throw new Error("probe failure");
      },
    }),
    /probe failure/,
  );
  await assert.rejects(fetch(address + "/api/v2/health"));
});
