import { test } from "node:test";
import assert from "node:assert/strict";
import { service } from "./service.mjs";
import { openStore, verifyCases, replaceMarkdown, seedRepository } from "./workload.mjs";
import { plans, controls, compare } from "./performance.mjs";
import { elasticsearch } from "./elastic.mjs";

test("exact oracle catches wrong editions, races and private hits before and after correction", async (t) => {
  const fixture = await service(
    t,
    {},
    { seed: (database, env) => seedRepository(database, env, 300, 32) },
  );
  const db = await openStore(fixture.database);
  fixture.after(() => db.end());
  await verifyCases(fixture, false);
  await plans(db, false);
  await controls(fixture, 300);
  await db.query("UPDATE fragments SET source='wrong' WHERE page='p00027' AND field='report'");
  await assert.rejects(verifyCases(fixture, false), /Sam Dolphin/);
  await db.query("UPDATE fragments SET source='first' WHERE page='p00027' AND field='report'");
  await replaceMarkdown(fixture);
  await verifyCases(fixture, true);
  await controls(fixture, 300, true);
});

test(
  "secondary candidates must be fresh, complete and independently rechecked",
  { skip: !process.env.NOTESENSE_ELASTICSEARCH_HOME },
  async (t) => {
    const app = await service(
      t,
      {},
      { seed: (database, env) => seedRepository(database, env, 300, 32) },
    );
    const db = await openStore(app.database);
    app.after(() => db.end());
    const engine = await elasticsearch();
    app.after(() => engine.close());
    assert.equal((await engine.sync(db, true)).indexed, 332);
    const secondary = await app.launch(undefined, engine.env);
    // The API is byte-for-byte the production code with the test adapter registered.
    const indexed = { ...app, url: secondary.url };
    const via = { ...app, url: app.url };
    const run = async (who, corrected, fallback = false) =>
      compare(via, app.url, who, corrected, fallback, undefined, indexed.url);
    await run("Both", false);
    await replaceMarkdown(app);
    await run("Both", true, true);
    assert.equal((await engine.sync(db)).indexed, 1);
    for (const who of ["Sam", "Mei", "Both", "Jo"]) await run(who, true);
  },
);
