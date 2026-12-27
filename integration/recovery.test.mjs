import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { job, service } from "./service.mjs";
import { rehearsal, snapshot, target } from "./recovery.mjs";
import { create, items, note, reviewer } from "./review.mjs";
import { pipeline } from "./pipeline.mjs";
import { testGroup } from "./directory.mjs";
import { openStore, one, seedRepository, verifyCases } from "./workload.mjs";

test("verify an isolated physical copy, reject older access and invalidate every old operation at cutover", async (t) => {
  const app = await service(
    t,
    {},
    { seed: (database, env) => seedRepository(database, env, 120, 10) },
  );
  let api = app.first;
  app.stop = () => api.close();
  app.start = async (env) => {
    await app.stop();
    api = await app.launch(app.url, env);
  };
  const page = "p00037";
  const user = await reviewer(app, "Mei", page);
  const layer = user.layer;
  const base = await user.save(create(layer, "Private checks", "private"));
  const old = note(layer, "Withdraw this observation");
  const written = await user.save(items(layer, base, [[0, old]]));
  const before = await user.view();
  const copy = await snapshot(app);
  assert.deepEqual(await user.view(), before);

  const operation = user.request([items(layer, written, [], [old.id])]);
  const receipt = await user.commit(operation);
  const pipelineApi = pipeline(app, "R-0037", page);
  const correction = {
    key: randomUUID(),
    grants: "v1",
    revision: "first",
    source: "<h1>Updated result</h1>",
  };
  const result = await pipelineApi.submit(correction);
  const grant = { key: randomUUID(), version: "v1" };
  const changed = await pipelineApi.grant([testGroup], grant);
  await app.start();
  assert.deepEqual(await user.commit(operation), receipt);
  assert.deepEqual(await pipelineApi.submit(correction), result);
  assert.deepEqual(await pipelineApi.grant([testGroup], grant), changed);
  const list = await user.call("/pages");
  const search = await user.find("Test");
  const changes = await user.call("/changes");
  assert.ok(list.after && search.after && changes.since);
  const current = await user.view();
  const expected = await verifyCases(app, true);
  const pin = await job(app.env, "checkpoint");
  const candidate = target(app, copy.database);
  const trust = {
    NOTESENSE_TRUST_POSITION: String(pin.position),
    NOTESENSE_TRUST_DIGEST: pin.digest,
  };
  const restore = (env) => job({ ...candidate, ...trust, ...env }, "restore");
  await assert.rejects(restore({ NOTESENSE_MAINTENANCE_TARGET: "wrong/target" }), /forbidden/);
  await assert.rejects(restore({ NOTESENSE_LINEAGE: randomUUID() }), /forbidden/);
  await assert.rejects(restore({ NOTESENSE_TRUST_POSITION: "1" }), /unavailable/);
  const db = await openStore(copy.database);
  app.after(() => db.end());
  const logins = () =>
    one(
      db,
      `SELECT (SELECT count(*)::int FROM login.sessions) AS sessions,
    (SELECT count(*)::int FROM login.keys) AS keys,(SELECT count(*)::int FROM login.attempts) AS attempts`,
    );
  assert.ok((await logins()).sessions > 0);
  await db.query("UPDATE items SET position=9 WHERE page='p00013' AND position=2");
  await assert.rejects(restore(), /unavailable/);
  assert.deepEqual(await job(app.env, "checkpoint"), pin);
  assert.deepEqual(await user.view(), current);
  assert.equal((await one(db, "SELECT ready FROM repository")).ready, false);
  assert.equal((await one(db, "SELECT verified FROM recovery")).verified, false);
  await db.query("UPDATE items SET position=2 WHERE page='p00013' AND position=9");
  await db.query("UPDATE fragments SET normal='wrong',display='wrong'");
  const { verified, preview, approve, activate } = await rehearsal(app, copy);
  assert.equal(verified.position, copy.position + 3);
  assert.equal(verified.replayed, 0); // the first attempt applied the suffix before detecting the damaged baseline
  assert.deepEqual(await logins(), { sessions: 0, keys: 0, attempts: 0 });
  await assert.rejects(job(approve, "activate"), /unavailable/);
  assert.deepEqual(await user.view(), current);

  await app.start(preview);
  await user.read(user.path, undefined, 401);
  const reader = await reviewer(app, "Mei", page);
  assert.deepEqual(await reader.view(), current);
  assert.deepEqual(await verifyCases(app, true), expected);
  assert.deepEqual((await reader.find("Withdraw this")).rows, []);
  const sam = await reviewer(app, "Sam", page);
  await sam.call(sam.path, undefined, 404);
  await reader.commit(operation, 503);
  await pipelineApi.submit({ ...correction, status: 503 });
  await pipelineApi.grant([testGroup], { ...grant, status: 503 });
  await app.stop();

  const restored = await activate();
  assert.notEqual(restored.NOTESENSE_EPOCH, app.env.NOTESENSE_EPOCH);
  assert.deepEqual(await logins(), { sessions: 0, keys: 0, attempts: 0 });
  await assert.rejects(job(app.env, "checkpoint"), /unavailable/);
  await app.start(restored);
  for (const previous of [reader, user]) await previous.read(previous.path, undefined, 401);
  const fresh = await reviewer(app, "Mei", page);
  assert.deepEqual(await fresh.view(), current);
  assert.deepEqual(await verifyCases(app, true), expected);
  assert.deepEqual(await fresh.commit(operation, 409), { code: "epoch" });
  for (const path of ["/pages?after=" + list.after, "/changes?since=" + changes.since])
    assert.deepEqual(await fresh.call(path, undefined, 409), { code: "cursor" });
  assert.deepEqual(await fresh.find("Test", search.after, 409), { code: "cursor" });
  assert.equal((await pipelineApi.submit({ ...correction, status: 409 })).code, "epoch");
  assert.equal((await pipelineApi.grant([testGroup], { ...grant, status: 409 })).code, "epoch");
  assert.equal((await pipelineApi.audit()).rows.length, 2);
  await fresh.save(items(layer, receipt.versions[0][1], [[0, note(layer, "Fresh observation")]]));
  assert.deepEqual(
    (await fresh.find("Fresh observation")).rows.map((r) => r.id),
    [page],
  );
  await pipelineApi.grant([], { epoch: restored.NOTESENSE_EPOCH });
  assert.equal((await pipelineApi.audit()).rows.length, 3);
  assert.equal((await job(restored, "checkpoint")).position, pin.position + 2);
});
