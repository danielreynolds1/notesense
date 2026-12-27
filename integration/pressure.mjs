import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { bearingWithSetup } from "../web/tests/fixtures/bearing.mjs";
import { distribution } from "../web/tests/benchmark/searchTrace.mjs";
import { reviewer, items, stroke, create } from "./review.mjs";
import { pipeline } from "./pipeline.mjs";
import { spans } from "./performance.mjs";
import { hitKey, oracle, one } from "./workload.mjs";

// Run after the gated cases. Neither the ungranted reports nor Sam's own
// working layer should change Both's search result at any point.
export async function pressure(app, db, small) {
  const read = [],
    writes = [],
    uploads = [];
  const user = await reviewer(app, "Both", "p00037");
  const writer = await reviewer(app, "Sam", "p00037");
  const layer = writer.layer + "-load";
  let version = await writer.save(create(layer, "working", "private"));
  const publish = pipeline(app, "load", "chart");
  const source = bearingWithSetup();
  const fanout = small ? 4 : 16;
  const limit = small ? 3 : 24;
  const readers = [];
  for (let i = 0; i < fanout; i++) readers.push(i ? await reviewer(app, "Both", "p00037") : user);
  const expected = oracle("Both", true);
  const start = performance.now();
  let running = true;
  async function query(user) {
    let n = 0;
    while (running || n < 2) {
      const at = performance.now();
      const response = await user.read("/search", { query: n++ % 2 ? "Dolphin" : "olph" });
      const elapsed = performance.now() - at;
      assert.deepEqual(response.json().rows.map(hitKey), expected);
      read.push({ elapsed, ...spans(response) });
      await wait(small ? 25 : 60);
    }
  }
  async function save() {
    for (let i = 0; i < limit; i++) {
      const at = performance.now();
      version = await writer.save(items(layer, version, [[i, stroke(layer, "load" + i)]]));
      writes.push(performance.now() - at);
      await wait(100);
    }
  }
  async function upload() {
    let revision;
    for (let i = 0; i < limit; i++) {
      const { grantVersion: grants } = await publish.context();
      const at = performance.now();
      const result = await publish.submit({ grants, revision, title: "Sustained " + i, source });
      uploads.push(performance.now() - at);
      assert.equal(result.ordinal, i + 1);
      revision = result.revision;
    }
  }
  const workload = Promise.all([save(), upload()]).finally(() => {
    running = false;
  });
  await Promise.all([workload, ...readers.map(query)]);
  const final = await one(
    db,
    "SELECT position::text,confirmed::text,(SELECT count(*)::int FROM outbox) AS pending FROM repository",
  );
  assert.equal(final.position, final.confirmed);
  assert.equal(final.pending, 0);
  return {
    fanout,
    elapsed: performance.now() - start,
    reads: read.length,
    checkpoint: final,
    service: distribution(read.map((r) => r.service)),
    queue: distribution(read.map((r) => r.queue)),
    directory: distribution(read.map((r) => r.directory)),
    database: distribution(read.map((r) => r.database)),
    endToEnd: distribution(read.map((r) => r.elapsed)),
    writeMs: distribution(writes),
    uploadMs: distribution(uploads),
    writes,
    uploads,
  };
}
