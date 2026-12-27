import assert from "node:assert/strict";
import { verifyCases } from "../workload.mjs";
import { pipeline } from "../pipeline.mjs";
import { reviewer } from "../review.mjs";
import { testApp, control, pods, witnessed, sql } from "./client.mjs";

const pair = pods();
assert.equal(pair.length, 2);
const a = testApp(pair[0]),
  b = testApp(pair[1]);
const probe = testApp();
for (let i = 0; i < 30 && witnessed.size < 2; i++) {
  const reply = await fetch(probe.url + "/api/v2/health");
  assert.equal(reply.status, 200);
  assert.deepEqual(await reply.json(), { ready: true });
}
assert.deepEqual([...witnessed].sort(), pair);
for (const app of [a, b]) {
  for (const path of ["/", "/notesense-sw.js", "/api/v2/health/live"]) {
    const reply = await fetch(app.url + path);
    assert.equal(reply.status, 200, path);
    assert.equal(reply.headers.get("x-drill-pod"), app.url.split("/").at(-1));
  }
  for (const path of [
    "/api/v1/pages/vib",
    "/api/v2/operator",
    "/convert/html",
    "/metrics",
    "/debug",
    "/run/db/ca.crt",
  ]) {
    const r = await fetch(app.url + path);
    assert.equal(r.status, 404, path);
  }
  const context = await pipeline(app, "R-0037", "p00037").context();
  assert.equal(context.epoch, app.env.NOTESENSE_EPOCH);
}
await control({ pageSize: 2 });
const user = await reviewer(a, "Both", "p00037", b.url);
assert.equal((await user.view(a.url)).id, "p00037");
const views = await verifyCases(probe, false);
const sessions = sql(
  "SELECT count(*)>0 AND bool_and(ssl) FROM pg_stat_activity JOIN pg_stat_ssl USING(pid) WHERE usename='ns_api'",
);
assert.equal(sessions, "t");
console.log(
  JSON.stringify({
    pods: pair,
    ready: true,
    signIn: "A to B",
    cases: Object.keys(views).length,
    lookups: (await control()).lookups,
  }),
);
