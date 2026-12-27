import assert from "node:assert/strict";
import { cpus, totalmem, release } from "node:os";
import { launch } from "../connected/fixture.mjs";
import { elasticsearch } from "../../../server/dist/tests/elastic.js";
import { dynamics } from "../../../server/dist/tests/service.js";
import {
  openStore,
  reader,
  replaceMarkdown,
  search,
  seedRepository,
  tenant,
  verifyCases,
  verifyHits,
} from "../../../server/dist/tests/workload.js";
import { profileIndex } from "../../../server/dist/tests/measure.js";
import { link } from "./searchLink.mjs";
import { gate, summarize, reference } from "./searchTrace.mjs";
import { phase } from "./searchWorkload.mjs";

assert(
  process.env.NOTESENSE_ELASTICSEARCH_HOME,
  "Set NOTESENSE_ELASTICSEARCH_HOME to the clean 9.6.0 distribution before running the comparison",
);
const cleanup = [];
try {
  const relay = await link();
  cleanup.push(relay.close);
  console.error("Seeding 50,000 accessible pages and 1,024 newer denied pages");
  const env = await launch(
    { after: (fn) => cleanup.push(fn) },
    { seed: seedRepository, transport: relay.connect },
  );
  const { dir, database, history } = env;
  dir.config.pageSize = 2;
  dir.config.delayMs = 25;
  const db = await openStore(database, tenant, "write");
  cleanup.push(() => db.end());
  assert.equal(env.setup.active, 50000);
  const info = {
    cpu: cpus()[0].model,
    ram: totalmem(),
    node: process.version,
    kernel: release(),
    chromium: env.browser.version(),
    network: reference,
    viewport: [1440, 1000],
    membership: { calls: 2, delayMsPerCall: 25 },
    ...env.setup,
    ...(await profileIndex(db)),
  };
  const measured = { postgres: {}, elastic: {} },
    details = { postgres: {}, elastic: {} };
  async function measure(engine, corrected) {
    console.error(engine + (corrected ? " · after correction" : " · before correction"));
    const run = await phase(env, relay, engine, corrected);
    Object.assign(measured[engine], run.cases);
    details[engine][corrected ? "corrected" : "initial"] = run.details;
    for (const [name, samples] of Object.entries(run.cases))
      console.error(name, JSON.stringify(summarize(samples)));
  }
  await measure("postgres", false);
  const engine = await elasticsearch();
  cleanup.push(() => engine.close());
  console.error("Building Elasticsearch from the same PostgreSQL snapshot");
  const build = await engine.sync(db, true);
  assert.equal(build.indexed, env.setup.active + env.setup.denied);
  await env.start(engine.candidates);
  await measure("elastic", false);
  const access = [];
  async function compare(who, fallback, corrected, expectedIds) {
    const v = reader(who);
    const native = await search(db, v, { query: "Dolphin" });
    const spans = { used: false, fallback: false };
    const indexed = await search(db, v, { query: "Dolphin" }, undefined, engine.candidates, spans);
    assert.equal(spans.fallback, fallback);
    // No authorised pages means the first recency probe exhausts the view.
    assert.equal(spans.used, !fallback && who !== "Jo");
    if (who === "Jo") assert.deepEqual(indexed.rows, []);
    assert.deepEqual(indexed, native);
    if (expectedIds)
      assert.deepEqual(
        native.rows.map((r) => r.id),
        expectedIds,
      );
    else if (who === "Both") verifyHits(native, corrected);
    access.push({ who, fallback, ids: indexed.rows.map((r) => r.id) });
  }
  for (const who of ["Both", "Sam", "Mei", "Jo"]) await compare(who, false, false);
  const changed = performance.now();
  await replaceMarkdown(db, history);
  const correctionMs = performance.now() - changed;
  await compare("Both", true, true);
  const update = await engine.sync(db);
  assert.equal(update.indexed, 1);
  await verifyCases(db, true);
  for (const who of ["Both", "Sam", "Mei", "Jo"]) await compare(who, false, true);
  await measure("elastic", true);
  await env.start();
  await measure("postgres", true);
  await env.grants([dynamics], "R-0027");
  await compare("Mei", true, true, ["p00042", "p00013"]);
  await compare("Both", true, true);
  const first = await engine.sync(db);
  await compare("Both", false, true);
  await compare("Mei", false, true, ["p00042", "p00013"]);
  await env.grants([], "R-0027");
  const remaining = ["p00013", "p00004"];
  await compare("Both", true, true, remaining);
  const last = await engine.sync(db);
  await compare("Both", false, true, remaining);
  await compare("Sam", false, true, ["p00004"]);
  assert.equal(first.indexed + last.indexed, 0);
  const results = Object.fromEntries(
    Object.entries(measured).map(([name, runs]) => [
      name,
      Object.fromEntries(
        Object.entries(runs).map(([k, v]) => [
          k,
          { ...summarize(v), totalsMs: v.map((sample) => sample.total) },
        ]),
      ),
    ]),
  );
  console.log(
    JSON.stringify(
      {
        info,
        results,
        details,
        correctionMs,
        elastic: {
          version: engine.version,
          startMs: engine.startMs,
          build,
          update,
          first,
          last,
          access,
        },
      },
      null,
      2,
    ),
  );
  for (const runs of Object.values(measured)) gate(runs);
} finally {
  for (const close of cleanup.reverse()) await close();
}
