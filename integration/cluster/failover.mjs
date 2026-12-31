import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

import {
  blocker,
  readState,
  saveState,
  pods,
  primaryName,
  kube,
  sql,
  testApp,
  until,
} from "./client.mjs";
import { pipeline } from "../pipeline.mjs";
import { reviewer, items, note } from "../review.mjs";
import { testGroup, dynamics } from "../directory.mjs";
import { verifyCases, replaceMarkdown } from "../workload.mjs";

const base = readState("before");
const backup = readState("backup");
assert.equal(backup.position, base.position);
const { id, page, layer, old } = base;
let { revision, grantVersion, version } = base;
const [A, B] = pods(),
  a = testApp(A),
  b = testApp(B);
assert.ok(A && B);
const pub = pipeline(a, id, page);
const user = await reviewer(a, "Mei", page, b.url);
const sam = await reviewer(b, "Sam", page, a.url);
const oldEpoch = user.session.epoch;
assert.equal(oldEpoch, a.env.NOTESENSE_EPOCH);
const repeat = process.argv.includes("--repeat");
if (repeat) {
  const visible = await user.view();
  revision = visible.latest;
  grantVersion = (await pub.grant([testGroup, dynamics])).grantVersion;
  version = await user.save(
    items(layer, visible.layers.find((l) => l.id === layer).version, [
      [1, note(layer, "Superseded factory observation")],
    ]),
  );
}
assert.equal((await sam.view(a.url)).latest, revision);
assert.equal((await sam.find("factory observation")).rows[0].id, page);
const prior = Number(sql("SELECT confirmed FROM repository WHERE position=confirmed"));
const { since } = await user.call("/changes", undefined, 200, a.url);
assert.equal(
  (await user.call("/changes?since=" + base.since, undefined, 409, b.url)).code,
  "cursor",
);
const changed = await user.save(items(layer, version, [], [old]));
const correction = {
  key: randomUUID(),
  title: "Machine support",
  type: "text/markdown",
  source: readFileSync(
    new URL("../../web/tests/fixtures/bearing-vibration.md", import.meta.url),
    "utf8",
  ),
  grants: grantVersion,
  revision,
};
const outcome = await pub.submit(correction);
const revoked = { version: grantVersion, key: randomUUID() };
const removed = await pub.grant([testGroup], revoked);
if (!repeat) await replaceMarkdown(b);
assert.deepEqual((await user.find("factory observation")).rows, []);
assert.deepEqual(await sam.call(sam.path, undefined, 404, a.url), { code: "missing" });
const save = user.request([items(layer, changed, [[1, note(layer, "Once after promotion")]])]);
const previous = primaryName();
assert.match(previous, /^notesense-pg-[0-9]+$/);
const lock = await blocker();
const uncertain = user.commit(save, 503, a.url).catch((error) => error);
await lock.blocked();
const start = performance.now();
kube("delete", "pod/" + previous, "--grace-period=1", "--wait=false");
const failure = await uncertain;
assert.deepEqual(failure, { code: "unavailable" });
const faultMs = performance.now() - start;
const promoted = await until(
  () => {
    const now = primaryName();
    if (now && now !== previous) return now;
  },
  "automatic failover",
  180000,
);
const elapsed = performance.now() - start;
await lock.closed;
const transient = [];
for (const app of [a, b]) {
  await until(
    async () => {
      const result = await fetch(app.url + "/api/v2/health", {
        signal: AbortSignal.timeout(2500),
      }).catch(() => ({ status: 0 }));
      transient.push(result.status);
      return result.status === 200;
    },
    "restored readiness",
    180000,
  );
}
const readyMs = performance.now() - start;
const result = await user.commit(save, 200, b.url);
assert.deepEqual(await user.commit(save, 200, a.url), result);
assert.deepEqual(await pub.submit({ ...correction, url: b.url }), outcome);
assert.deepEqual(await pub.grant([testGroup], { ...revoked, url: b.url }), removed);
const expected = await user.view(b.url);
assert.equal(expected.layers[0].items.length, 2);
assert.equal(expected.latest, outcome.revision);
for (const url of [a.url, b.url]) {
  assert.equal((await pub.context(undefined, { url })).epoch, oldEpoch);
  assert.deepEqual(await sam.call(sam.path, undefined, 404, url), { code: "missing" });
  assert.deepEqual((await sam.find("Machine support", undefined, 200, url)).rows, []);
  assert.deepEqual((await user.find("factory observation", undefined, 200, url)).rows, []);
  assert.deepEqual(
    (await user.find("Once after promotion", undefined, 200, url)).rows.map((x) => x.id),
    [page],
  );
  assert.deepEqual(await user.view(url), expected);
}
assert.equal(sql("SELECT count(*) FROM receipts WHERE mutation='" + save.mutation + "'"), "1");
assert.equal(
  sql(
    "SELECT count(*) FROM items WHERE page='" +
      page +
      "' AND data::text LIKE '%Once after promotion%'",
  ),
  "1",
);
const change = await user.call("/changes?since=" + since, undefined, 200, b.url);
assert.equal(change.rows.filter((r) => r.id === page).length, 1);
assert.equal(change.more, false);
const views = await verifyCases(b, true);
const position = Number(sql("SELECT confirmed FROM repository WHERE confirmed=position"));
assert.equal(position, prior + (repeat ? 4 : 5));
saveState("after", {
  id,
  page,
  outcome,
  correction,
  revoked,
  expected,
  save,
  result,
  views,
  position,
});
await until(
  () => kube("get", "cluster", "notesense-pg", "-o", "jsonpath={.status.readyInstances}") === "3",
  "rejoined standby",
  300000,
);
assert.equal(
  sql("SELECT count(*) FROM pg_stat_replication WHERE sync_state='quorum' AND state='streaming'"),
  "2",
);
console.log(
  JSON.stringify({
    previous,
    promoted,
    faultMs,
    elapsed,
    readyMs,
    failures: transient.filter((s) => s !== 200).length,
    position,
    durableAcknowledgements: true,
    unchangedEpoch: true,
    withdrawn: true,
    deleted: true,
    uniqueSave: true,
    views: Object.keys(views).length,
  }),
);
