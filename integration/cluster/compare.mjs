import assert from "node:assert/strict";
import { control, pods, readState, saveState, sql, testApp } from "./client.mjs";
import { staff, dynamics, testGroup } from "../directory.mjs";
import { reviewer } from "../review.mjs";
import { pipeline } from "../pipeline.mjs";
import { digest, verifyCases } from "../workload.mjs";

const app = testApp();
const restored = process.argv.includes("--restored");
const active = process.argv.includes("--active");
const preview = restored && !active;
const start = performance.now();
assert.equal(pods().length, preview ? 1 : 2);
const before = readState("before");
const prior = readState("after");
const { page, position, expected, save } = prior;
assert.equal(sql("SELECT position FROM repository WHERE position=confirmed"), String(position));
await control({ delayMs: 0, pageSize: 999, expires: 3600, renewMs: 0 });

// Independent SQL over the grants, current reports and each reader's personal edits.
// Compare every field returned by every continuation, not just the first window.
const groups = { Sam: [dynamics], Mei: [testGroup], Both: [dynamics, testGroup], Jo: [] };
async function enumerate(who, user) {
  const groupList = groups[who].map((id) => "'" + id + "'").join(",");
  const [count, hash] = sql(`
    WITH permitted AS (
      SELECT DISTINCT analysis FROM grants WHERE group_id=ANY(ARRAY[${groupList}]::text[])
    ), visible AS (
      SELECT p.id,p.analysis,r.title,r.id AS latest,greatest(p.edited_at,m.edited_at) AS t,
        p.version||coalesce(m.version,'') AS version
      FROM permitted JOIN pages p USING(analysis)
      JOIN reports r ON r.page=p.id AND r.id=p.latest
      LEFT JOIN personal m ON m.page=p.id AND m.author='${staff[who]}'
    )
    SELECT count(*),encode(sha256(convert_to(coalesce(string_agg(
       concat_ws(chr(31),id,analysis,title,latest,t,version),chr(30) ORDER BY t DESC,id),''),'UTF8')),'hex')
    FROM visible`).split("|");
  const lines = [];
  let after,
    seeded = 0;
  do {
    const result = await user.call("/pages" + (after ? "?after=" + encodeURIComponent(after) : ""));
    assert.ok(result.rows.length <= 20 && (!result.after || result.rows.length === 20));
    for (const r of result.rows) {
      if (/^p\d{5}$/.test(r.id)) seeded++;
      else assert.equal(r.id, page);
      lines.push([r.id, r.analysis, r.title, r.latest, r.editedAt, r.version].join("\x1f"));
    }
    assert.ok(lines.length <= Number(count));
    after = result.after;
  } while (after);
  assert.equal(lines.length, Number(count));
  assert.equal(digest(lines.join("\x1e")), hash, who);
  if (who === "Both") assert.equal(seeded, 50000);
  if (who === "Jo") assert.equal(lines.length, 0);
  return { seeded, pages: lines.length, hash };
}

async function inspect(who, user) {
  const allowed = groups[who].includes(testGroup);
  const rows = async (query) => (await user.find(query)).rows.map((row) => row.id);
  for (const query of ["Sam only scratchpad", "factory observation"])
    assert.deepEqual(await rows(query), []);
  assert.deepEqual(await rows("Once after promotion"), allowed ? [page] : []);
  if (!allowed) {
    assert.deepEqual(await user.call(user.path, undefined, 404), { code: "missing" });
    const layout = user.path + "/revisions/" + before.revision + "/resources/layout";
    assert.deepEqual(await user.call(layout, undefined, 404), { code: "missing" });
    return;
  }
  const view = await user.view();
  assert.deepEqual(view, expected);
  const items = view.layers.flatMap((layer) => layer.items.map(([id]) => [layer.id, id]));
  const data = await user.call(user.path + "/items", { items, version: view.version });
  assert.equal(data.length, 2);
  assert.equal(data[0][1].binding.reference, before.revision);
  assert.equal(data[0][1].binding.key, "vibration-trace");
  assert.match(JSON.stringify(data[1][1]), /Once after promotion/);
  for (const rev of view.revisions) {
    const path = user.path + "/revisions/" + rev.id;
    assert.deepEqual(await user.call(path), rev);
    for (const asset of [rev.layout, ...rev.images]) {
      const { rawPayload } = await user.read(path + "/resources/" + asset.id);
      assert.equal(rawPayload.byteLength, asset.bytes);
      assert.equal(digest(rawPayload), asset.digest);
    }
  }
  return data;
}

const cases = await verifyCases(app, true);
assert.deepEqual(cases, prior.views);
const observations = { position, cases, access: {}, annotations: {} };
const users = {};
for (const who of Object.keys(groups)) {
  const user = (users[who] = await reviewer(app, who, page));
  assert.equal(user.session.epoch, app.env.NOTESENSE_EPOCH);
  const annotations = await inspect(who, user);
  if (annotations) observations.annotations[who] = annotations;
}
const mei = users.Mei;
const pub = pipeline(app, prior.id, page);
if (preview) {
  assert.equal((await mei.commit(save, 503)).code, "unavailable");
  assert.equal((await pub.context(undefined, { status: 503 })).code, "unavailable");
  assert.equal((await pub.submit({ ...prior.correction, status: 503 })).code, "unavailable");
}
if (active) {
  const live = (await pub.context()).epoch;
  assert.equal(live, app.env.NOTESENSE_EPOCH);
  assert.notEqual(live, save.epoch);
  for (const name of ["original-session", "preview-session"]) {
    const { headers, after, since } = readState(name);
    const res = await fetch(app.url + "/api/v2" + mei.path, { headers });
    assert.equal(res.status, 401);
    assert.deepEqual(await res.json(), { code: "sign_in" });
    assert.equal((await mei.find("Test", after, 409)).code, "cursor");
    assert.equal(
      (await mei.call("/changes?since=" + encodeURIComponent(since), undefined, 409)).code,
      "cursor",
    );
  }
  assert.equal((await mei.commit(save, 409)).code, "epoch");
  assert.equal(
    (await pub.submit({ ...prior.correction, epoch: save.epoch, status: 409 })).code,
    "epoch",
  );
  assert.equal(
    (await pub.grant([testGroup], { ...prior.revoked, epoch: save.epoch, status: 409 })).code,
    "epoch",
  );
}
if (!active) {
  const { since } = await mei.call("/changes");
  const { after } = await mei.find("Test");
  assert.ok(after && since);
  saveState(preview ? "preview-session" : "original-session", {
    headers: mei.headers,
    since,
    after,
  });
}
// A digest over every rebuilt row also detects omitted or extra material that
// happens not to match the sample terms. No text leaves the database here.
const [fragments, index] = sql(`SELECT count(*),encode(sha256(string_agg(sha256(convert_to(
    to_jsonb(f)::text,'UTF8')),''::bytea ORDER BY page,field,source,part)),'hex') FROM fragments f`).split(
  "|",
);
assert.ok(Number(fragments) > 350000);
observations.projection = { fragments, index };
await Promise.all(
  Object.entries(users).map(async ([who, user]) => {
    const summary = await enumerate(who, user);
    observations.access[who] = summary;
    console.log(who, summary.pages, "authorised pages verified");
  }),
);
assert.equal(sql("SELECT position FROM repository WHERE position=confirmed"), String(position));
if (restored) {
  assert.deepEqual(observations, readState("reference"));
  if (preview) saveState("compared", observations);
} else saveState("reference", observations);
console.log(
  JSON.stringify({
    position,
    active,
    preview,
    views: Object.keys(cases).length,
    fragments: Number(fragments),
    ms: performance.now() - start,
  }),
);
