import assert from "node:assert/strict";
import test from "node:test";
import { statSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { meta } from "../src/repo/store";
import { serviceFixture } from "./repository-fixture";
import { dynamics, testGroup } from "./directory";

const analysis = "VIB-17";
const inspect = { operation: "inspect", analysis };
test("only authorised operators at the local socket can see the management view", async (t) => {
  const { app, operator, signIn, client, db } = await serviceFixture(t);
  const { send, admin, publisher, options } = operator;
  assert.equal(statSync(options.socket).mode & 0o777, 0o600);
  const engineer = await signIn("Sam");
  for (const creds of [
    { ...publisher, tenant: dynamics },
    { ...publisher, id: "Sam", key: engineer.session.context },
    { ...publisher, key: randomUUID() },
  ]) {
    await assert.rejects(send(inspect, creds), { code: "forbidden" });
  }
  const view = await send<{ groups: string[] }>(inspect);
  assert.deepEqual(view.groups, [dynamics, testGroup]);
  assert(!/hypothesis|author|calibration|sam-circle/i.test(JSON.stringify(view)));
  await assert.rejects(
    send({
      operation: "grants",
      analysis,
      expected: "start",
      groups: [],
      epoch: meta(db).epoch,
      mutation: "no",
    }),
    { code: "forbidden" },
  );
  await assert.rejects(send({ operation: "publish", analysis }, admin), { code: "forbidden" });
  await assert.rejects(send({ operation: "pages", analysis }), { code: "forbidden" });
  await client(engineer)("/operator", inspect, 404);
  const direct = await app.inject({
    url: "/api/v2/pages",
    headers: { authorization: "Bearer " + publisher.key },
  });
  assert.equal(direct.statusCode, 401);
});
test("competing administrators, lost replies, both grants withdrawn, audit and stale commands", async (t) => {
  const { operator, signIn, client, db } = await serviceFixture(t);
  const { send, admin, second } = operator;
  const sam = client(await signIn("Sam")),
    both = client(await signIn("Both"));
  await sam("/pages/vib");
  const first = {
    operation: "grants",
    analysis,
    expected: "start",
    groups: [testGroup],
    epoch: meta(db).epoch,
    mutation: "withdraw",
  };
  const raced = await Promise.allSettled([
    send(first, admin),
    send({ ...first, mutation: "concurrent" }, second),
  ]);
  assert.equal(raced.filter((r) => r.status === "fulfilled").length, 1);
  const loser = raced.find((r) => r.status === "rejected")!;
  assert.equal(loser.reason.code, "stale");
  const actor = raced[0]!.status === "fulfilled" ? admin : second;
  const request = actor === admin ? first : { ...first, mutation: "concurrent" };
  const version = (await send<{ version: string }>(request, actor)).version;
  assert.equal(db.prepare("SELECT count(*) AS n FROM audit").get()!.n, 1);
  await assert.rejects(send({ ...request, groups: [dynamics] }, actor), { code: "replay" });
  await sam("/pages/vib", undefined, 404);
  await both("/pages/vib");
  await send({ ...first, groups: [], expected: version, mutation: "all" }, admin);
  await both("/pages/vib", undefined, 404);
  assert.equal(db.prepare("SELECT count(*) AS n FROM grants WHERE analysis=?").get(analysis)!.n, 0);
  const log = db.prepare("SELECT * FROM audit").all();
  assert.equal(log.length, 2);
  assert(
    log.every(
      (r) => r.actor && r.accepted && r.outcome === "committed" && r.operation === "grants",
    ),
  );
  assert(!/hypothesis|author|calibration|sam-circle/i.test(JSON.stringify(log)));
});
