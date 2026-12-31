import assert from "node:assert/strict";
import { cpus, totalmem, release } from "node:os";
import { launch } from "../connected/fixture.mjs";
import { elasticsearch } from "../../../integration/elastic.mjs";
import { dynamics, testGroup } from "../../../integration/directory.mjs";
import {
  openStore,
  profileIndex,
  replaceMarkdown,
  seedRepository,
  verifyCases,
} from "../../../integration/workload.mjs";
import { pressure } from "../../../integration/pressure.mjs";
import { plans, compare, controls } from "../../../integration/performance.mjs";
import { link } from "./searchLink.mjs";
import { gate, summarize, reference } from "./searchTrace.mjs";
import { phase } from "./searchWorkload.mjs";

assert(
  process.env.NOTESENSE_ELASTICSEARCH_HOME,
  "Set NOTESENSE_ELASTICSEARCH_HOME to the clean 9.6.0 distribution before running the comparison",
);
const small = process.argv.includes("--small");
const count = small ? 300 : 50000,
  denied = small ? 32 : 1024,
  samples = small ? 10 : 100;
const cleanup = [];
try {
  const relay = await link();
  cleanup.push(relay.close);
  console.error("Seeding", count, "accessible pages and", denied, "newer denied pages");
  const env = await launch(
    { after: (fn) => cleanup.push(fn) },
    { seed: (db, env) => seedRepository(db, env, count, denied), transport: relay.connect },
  );
  const { dir, database } = env;

  const db = await openStore(database);
  cleanup.push(() => db.end());
  assert.equal(env.setup.active, count);
  const info = {
    release: !small,
    samples,
    identities: await verifyCases(env, false),
    controls: await controls(env, count),
    plans: await plans(db, !small),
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
  dir.config.pageSize = 2;
  dir.config.delayMs = 25;
  const measured = { postgres: {}, elastic: {} },
    details = { postgres: {}, elastic: {} };
  async function measure(engine, corrected) {
    console.error(engine + (corrected ? " · after correction" : " · before correction"));
    const run = await phase(env, relay, engine, corrected, samples);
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
  await env.start(engine.env);
  await measure("elastic", false);
  const access = [];
  const independent = await env.launch();
  async function crossCheck(who, fallback, corrected, ids) {
    access.push(await compare(env, independent.url, who, corrected, fallback, ids));
  }
  dir.config.delayMs = 0;
  for (const who of ["Both", "Sam", "Mei", "Jo"]) await crossCheck(who, false, false);
  const changed = performance.now();
  await replaceMarkdown(env);
  const correctionMs = performance.now() - changed;
  await crossCheck("Both", true, true);
  const update = await engine.sync(db);
  assert.equal(update.indexed, 1);
  info.corrected = await verifyCases(env, true);
  for (const who of ["Both", "Sam", "Mei", "Jo"]) await crossCheck(who, false, true);
  dir.config.delayMs = 25;
  await measure("elastic", true);
  await env.start();
  await measure("postgres", true);
  dir.config.delayMs = 0;
  await env.start(engine.env);
  await env.grants([dynamics], "R-0027");
  await crossCheck("Mei", true, true, ["p00042", "p00013"]);
  await crossCheck("Both", true, true);
  const first = await engine.sync(db);
  await crossCheck("Both", false, true);
  await crossCheck("Mei", false, true, ["p00042", "p00013"]);
  await env.grants([], "R-0027");
  const remaining = ["p00013", "p00004"];
  await crossCheck("Both", true, true, remaining);
  const last = await engine.sync(db);
  await crossCheck("Both", false, true, remaining);
  await crossCheck("Sam", false, true, ["p00004"]);
  assert.equal(first.indexed + last.indexed, 0);
  await env.start();
  await env.grants([dynamics, testGroup], "R-0027");
  dir.config.pageSize = 999;
  console.error("Concurrent reader, annotation and publication checks");
  const load = await pressure(env, db, small);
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
        load,
        trials: measured,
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
  if (!small) for (const runs of Object.values(measured)) gate(runs);
} finally {
  for (const close of cleanup.reverse()) await close();
}
