// All client traffic traverses the non-affine ClusterIP. A separate test
// sidecar can reject a connection before dispatch or withhold one reply.
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { attempt } from "../../web/tests/connected/reader.mjs";
import { pipeline } from "../pipeline.mjs";
import { dynamics, testGroup } from "../directory.mjs";
import { create, items, note, stroke, reviewer } from "../review.mjs";
import { bearingWithSetup } from "../../web/tests/fixtures/bearing.mjs";
import { testApp, control, pods, sql, kube, until, blocker, witnessed } from "./client.mjs";

const [A, B] = pods(),
  a = testApp(A),
  b = testApp(B);
assert.ok(A && B && A !== B);
// A previously interrupted rehearsal can have active synthetic grants.
for (const old of sql("SELECT DISTINCT analysis FROM grants WHERE analysis LIKE 'Review-%'")
  .split("\n")
  .filter(Boolean))
  await pipeline(b, old).grant([]);
const id = "Review-" + randomUUID().slice(0, 8);
const report = id + "-01";
const pub = pipeline(a, id, report);
const key = randomUUID();
const source = bearingWithSetup();
const initial = { key, source, title: id + " Venturi" };
const first = await pub.submit(initial);
assert.deepEqual(await pub.submit({ ...initial, url: b.url }), first);
const grant = { key: randomUUID(), version: (await pub.context()).grantVersion, url: b.url };
const granted = await pub.grant([testGroup, dynamics], grant);
assert.deepEqual(await pub.grant([testGroup, dynamics], { ...grant, url: a.url }), granted);

for (let n = 2; n <= 23; n++) {
  await pipeline(n % 2 === 0 ? b : a, id, id + "-" + String(n).padStart(2, "0")).submit({
    source: "## Review\n\nUnchanged result.",
    type: "text/markdown",
    title: id + " Venturi",
    grants: granted.grantVersion,
  });
}
const term = id + " Venturi";
const login = await attempt(a.url, a.origin, a.dir.authorize);
for (const [pod, outcome] of [
  [b, "complete"],
  [a, "failed"],
]) {
  const response = await fetch(pod.url + login.path, { headers: { cookie: login.cookie } });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/?signin=" + outcome);
}
const previous = (await control({ expires: 20, renewMs: 120, pageSize: 2 })).renewals;
const mei = await reviewer(a, "Mei", report, b.url);
await control({ expires: 3600 });
await Promise.all([mei.view(a.url), mei.view(b.url)]);
assert.equal((await control({ renewMs: 0 })).renewals, previous + 1);
const sam = await reviewer(b, "Sam", report, a.url);
const mine = await mei.save(create(mei.layer, "Reminder", "private"));
const mark = await sam.save(create(sam.layer));
const change = sam.request([items(sam.layer, mark, [[0, stroke(sam.layer)]])]);
const uncertain = sam.read(
  sam.path + "/commits",
  change,
  502,
  { "x-drill-injection": "lost" },
  a.url,
);
await until(
  () =>
    sql(
      "SELECT EXISTS(SELECT 1 FROM receipts r JOIN repository c ON c.confirmed>=r.position WHERE r.mutation='" +
        change.mutation +
        "')",
    ) === "t",
  "confirmed edit",
  15000,
);
// The caller still hasn't received the receipt.
assert.equal(await Promise.race([uncertain.then(() => "early"), wait(80, "waiting")]), "waiting");
const viewed = await mei.view(a.url);
const { since } = await mei.call("/changes", undefined, 200, a.url);
const firstPage = await mei.find(term, undefined, 200, a.url);
assert.equal(firstPage.rows.length, 20);
assert.ok(firstPage.after);

const upload = pipeline(a, id, id + "-24");
const late = {
  key: randomUUID(),
  source,
  title: id + " Partial transfer",
  grants: granted.grantVersion,
};
const incomplete = upload
  .submit({ ...late, headers: { "x-drill-injection": "partial" }, status: [400, 502] })
  .catch((e) => e);
await until(
  () => {
    const log = kube("logs", A, "-c", "witness");
    return log.includes("Withheld committed reply") && log.includes("Forwarded first 128 bytes");
  },
  "both interrupted requests on A",
  6000,
);
assert.equal(sql("SELECT count(*) FROM pages WHERE id='" + id + "-24'"), "0");
kube("delete", "pod/" + A, "--wait=false");
await uncertain;
// Kestrel can reject the truncated multipart body during drain, or
// the interrupted connection can close before a response reaches ingress.
const rejection = await incomplete;
assert.ok(["transport", "invalid"].includes(rejection.code), String(rejection));
const reachable = async (app) =>
  until(
    async () => (await fetch(app.url + "/api/v2/health")).status === 200,
    "Service endpoint",
    15000,
  );
await reachable(b);
const next = await mei.find(term, firstPage.after, 200, b.url);
assert.equal(next.rows.length, 3);
assert.equal(next.after, null);
assert.equal(new Set([...firstPage.rows, ...next.rows].map((r) => r.id)).size, 23);
assert.deepEqual(await mei.call("/changes?since=" + since, undefined, 200, b.url), {
  since,
  more: false,
  rows: [],
});
assert.deepEqual(
  await mei.call(
    mei.path + "/refresh",
    { version: viewed.version, layers: viewed.layers.map((l) => [l.id, l.version]) },
    200,
    b.url,
  ),
  { unchanged: true },
);
assert.deepEqual(await mei.view(b.url), viewed);
const other = await mei.commit(
  mei.request([items(mei.layer, mine, [[0, note(mei.layer, "Bearing calibration")]])]),
  200,
  b.url,
);
assert.ok(other.versions[0][1]);
const original = await sam.commit(change, 200, b.url);
assert.equal(original.mutation, change.mutation);
assert.equal(sql("SELECT count(*) FROM receipts WHERE mutation='" + change.mutation + "'"), "1");
assert.equal(sql("SELECT count(*) FROM items WHERE page='" + report + "'"), "2");
assert.equal((await mei.find("Bearing calibration", undefined, 200, b.url)).rows.length, 1);
assert.equal((await sam.find("Bearing calibration", undefined, 200, b.url)).rows.length, 0);
assert.equal((await upload.metadata({ url: b.url, status: 404 })).code, "missing");
assert.deepEqual((await mei.find(late.title, undefined, 200, b.url)).rows, []);
const published = await upload.submit({ ...late, url: b.url });
assert.equal(published.ordinal, 1);

const C = await until(() => pods().find((name) => name !== A && name !== B), "replacement API");
const c = testApp(C);
await reachable(c);
assert.deepEqual(await upload.submit({ ...late, url: c.url }), published);
assert.deepEqual(await sam.commit(change, 200, c.url), original);
assert.equal((await sam.view(c.url)).layers[0].items.length, 1);
const former = (await sam.find(term, undefined, 200, c.url)).after;
const logout = async (reads) => {
  const s = await reviewer(b, "Sam", report, c.url);
  const barrier = await blocker(reads);
  const pending = reads
    ? s.call(s.path, undefined, 401, c.url)
    : s.commit(
        s.request([items(s.layer, original.versions[0][1], [[1, stroke(s.layer, "blocked")]])]),
        401,
        c.url,
      );
  try {
    await barrier.blocked();
    await s.read("/sign-out", {}, 204, {}, b.url);
  } finally {
    await barrier.release();
  }
  assert.deepEqual(await pending, { code: "sign_in" });
  await s.read(s.path, undefined, 401, {}, b.url);
};
await logout(false);
await logout(true);
await sam.read("/sign-out", {}, 204, {}, b.url);
await sam.read(sam.path, undefined, 401, {}, c.url);
const again = await reviewer(b, "Sam", report, c.url);
assert.deepEqual(await again.find(term, former, 409, b.url), { code: "cursor" });
await pub.grant([testGroup], { version: granted.grantVersion, url: b.url });
for (const url of [b.url, c.url]) {
  assert.deepEqual((await again.find(term, undefined, 200, url)).rows, []);
  assert.deepEqual(await again.call(again.path, undefined, 404, url), { code: "missing" });
  assert.deepEqual(await again.commit(change, 404, url), { code: "missing" });
  assert.equal((await mei.view(url)).layers.length, 2);
}
const version = await pipeline(b, id, report).context();
await pub.grant([], { url: c.url, version: version.grantVersion });
assert.equal(sql("SELECT count(*) FROM items WHERE page='" + report + "'"), "2");
console.log(
  JSON.stringify({
    witnessed: [...witnessed],
    crossPodLogin: true,
    replayedCallback: "refused",
    renewals: 1,
    windows: [firstPage.rows.length, next.rows.length],
    lostEdit: "reconciled",
    partialUpload: "reconciled",
    logoutWhileQueued: ["read", "write"],
    withdrawal: "both",
    epochPreserved: mei.session.epoch === a.env.NOTESENSE_EPOCH,
  }),
);
