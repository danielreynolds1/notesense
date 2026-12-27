import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import pg from "pg";
import { staff, dynamics, testGroup } from "./directory.mjs";
import { connection, job } from "./service.mjs";
import { pipeline } from "./pipeline.mjs";
import { note, reviewer } from "./review.mjs";
import { bearingWithSetup } from "../web/tests/fixtures/bearing.mjs";
import { inkFixture } from "../web/tests/benchmark/inkFixture.mjs";

export const seed = 20261226;
const repeated = "The bottlenosedolphins swim with a second Dolphin.";
const titleHit = "Dolphin sightings";
export const expected = [
  ["p00037", "report", "first", "Study Dolphin today."],
  ["p00027", "report", "first", "Identify Dolphin here."],
  ["p00013", "note", null, repeated],
  ["p00004", "title", null, titleHit],
];
export const hitKey = (row) => [row.id, row.field, row.revision ?? null, row.excerpt];
export const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");

export async function openStore(database) {
  connection(database);
  const db = new pg.Client({ connectionString: database });
  await db.connect();
  return db;
}
export async function atomic(db, fn, mode = "write") {
  await db.query(mode === "read" ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY" : "BEGIN");
  try {
    const result = await fn();
    await db.query("COMMIT");
    return result;
  } catch (error) {
    await db.query("ROLLBACK");
    throw error;
  }
}
export const rows = async (db, sql, ...args) => (await db.query(sql, args)).rows;
export const one = async (db, sql, ...args) => (await rows(db, sql, ...args))[0];
export const meta = (db) => one(db, "SELECT epoch,lineage,position::text,tip FROM repository");
export const profileIndex = (db) =>
  one(
    db,
    `SELECT pg_database_size(current_database())::float8 AS "dbBytes",
    pg_relation_size('fragment_infix')::float8 AS "indexBytes",
    pg_total_relation_size('fragments')::float8 AS "projectionBytes",current_setting('server_version') AS postgres`,
  );

const markdown = (word) => "## Observation\n\n{#Q2}\nStudy **" + word + "** today.";
export async function replaceMarkdown(app) {
  const api = pipeline(app, "R-0037", "p00037");
  const current = await api.metadata();
  assert.equal(current.revision, "first");
  return api.submit({
    title: "Test report 37",
    source: markdown("Orca"),
    type: "text/markdown",
    revision: current.revision,
    grants: (await api.context()).grantVersion,
  });
}

export function oracle(who, corrected) {
  const available = corrected ? [] : [expected[0]];
  if (who === "Sam") return [...available, expected[1], expected[3]];
  if (who === "Mei")
    return [
      ["p00042", "note", null, "Dolphin confidential"],
      ...available,
      ["p00027", "note", null, "Dolphin confidential"],
      expected[2],
    ];
  if (who === "Both") return [...available, ...expected.slice(1)];
  assert.equal(who, "Jo");
  return [];
}
export async function verifyCases(app, corrected) {
  const observed = {};
  for (const who of ["Sam", "Mei", "Both", "Jo"]) {
    const user = await reviewer(app, who, "p00037");
    for (const query of ["Dolphin", "olph"]) {
      const results = await user.find(query);
      assert.equal(results.after, null);
      const identities = results.rows.map(hitKey);
      assert.deepEqual(identities, oracle(who, corrected), who + " " + query);
      observed[who + " " + query] = identities;
    }
  }
  return observed;
}

export async function templates(env) {
  assert.equal(new URL(env.NOTESENSE_CONVERTER_URL).hostname, "127.0.0.1");
  const base64 = bearingWithSetup().match(/base64,([^"]+)/)[1];
  const html = (word, image) =>
    '<h2>Observation</h2><table><tr><td data-id="Q2">Identify ' +
    word +
    " here.</td></tr></table>" +
    (image ? '<img alt="Chart" src="data:image/png;base64,' + base64 + '">' : "");
  const templates = [];
  for (const [format, content, id] of [
    ["html", html("temperature", true), "one"],
    ["markdown", markdown("pressure"), "one"],
    ["html", html("Dolphin", true), "first"],
    ["markdown", markdown("Dolphin"), "first"],
    ["html", html("Whale"), "second"],
    ["html", html("Dolphin"), "denied"],
  ]) {
    const source = Buffer.from(content);
    const r = await fetch(env.NOTESENSE_CONVERTER_URL + "/convert/" + format, {
      method: "POST",
      headers: {
        authorization: "Bearer " + env.NOTESENSE_CONVERTER_SECRET,
        "content-type": "application/octet-stream",
      },
      body: source,
    });
    const doc = await r.json();
    assert.equal(r.status, 200, doc.code);
    assert.equal(doc.digest, digest(source));
    const images = doc.assets.map((a) => ({ ...a, bytes: Buffer.from(a.bytes, "base64") }));
    const layout = { id: "layout", bytes: Buffer.from(JSON.stringify(doc.layout)) };
    const ref = ({ bytes, ...rest }) => ({ ...rest, bytes: bytes.length, digest: digest(bytes) });
    const descriptor = {
      id,
      ordinal: id === "second" ? 2 : 1,
      layout: ref(layout),
      images: images.map(ref),
    };
    templates.push({
      id,
      blocks: doc.fragments,
      regions: doc.layout.regions,
      format,
      source,
      descriptor,
      assets: [layout, ...images],
      converter: doc.converter,
      warnings: doc.warnings,
    });
  }
  return templates;
}
async function insertReports(db, ids, r) {
  await db.query(
    `INSERT INTO reports SELECT p.id,$2,$3,$4,$5,$6,$7,$8,$9,$10,p.title,$11 FROM pages p WHERE p.id=ANY($1)`,
    [
      ids,
      r.id,
      r.descriptor.ordinal,
      r.descriptor,
      JSON.stringify(r.blocks),
      JSON.stringify(r.regions),
      r.source,
      r.format,
      digest(r.source),
      r.converter,
      JSON.stringify(r.warnings),
    ],
  );
  for (const asset of r.assets)
    await db.query("INSERT INTO resources SELECT unnest($1::text[]),$2,$3,$4,$5", [
      ids,
      r.id,
      asset.id,
      asset.bytes,
      digest(asset.bytes),
    ]);
}
function vocabulary() {
  let state = seed;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
  const common =
    "the image includes three samples with different values for each week in the table compare changes over time and explain how to read a photograph graph recorded observations marked on this page by using example data from class find indicate which higher number follows experiment taking place notes below use complete sentences describe reasoning".split(
      " ",
    );
  const syllables =
    "ba be bi bo bu ca ce ci co cu da de di do du fa fe fi fo fu ga ge gi go gu ka ke ki ko ku la le li lo lu ma me mi mo mu na ne ni no nu ra re ri".split(
      " ",
    );
  const word = (v) =>
    syllables[v % 48] + syllables[Math.floor(v / 48) % 48] + syllables[Math.floor(v / 2304) % 48];
  const dictionary = Array.from({ length: 102400 }, (_, i) => word(i));
  return () =>
    Array.from({ length: 123 }, () => {
      const n = next() >>> 2;
      return n % 5 < 2
        ? dictionary[(next() >>> 4) % dictionary.length]
        : common[(next() >>> 8) % common.length];
    }).join(" ");
}

const stamp = 1700000000000;
const analysisFor = (n) => "R-" + String(n % 1000).padStart(4, "0");
function groupsFor(n) {
  const a = n % 1000;
  if (a === 4) return [dynamics];
  if (a === 13) return [testGroup];
  if (a === 27 || a === 37 || a % 3 === 0) return [dynamics, testGroup];
  return a % 3 === 1 ? [dynamics] : [testGroup];
}

function box(id, text, index) {
  const data = note("fixture", text);
  return {
    ...data,
    id,
    bounds: { left: -260, right: 260, top: index * 380, bottom: index * 380 + 360 },
  };
}
// Bootstrap synthetic canonical rows before any API is running. The first
// real operation is journalled relative to this disposable physical baseline.
export async function seedRepository(database, env, count = 50000, denied = 1024) {
  const db = await openStore(database);
  try {
    const docs = await templates(env);
    return await seedRows(db, docs, count, denied, () => job(env, "rebuild"));
  } finally {
    await db.end();
  }
}
export async function seedRows(db, docs, count, denied, rebuild) {
  assert(count >= 100);
  const start = performance.now();
  assert.equal(await one(db, "SELECT 1 FROM pages"), undefined);
  const text = vocabulary(),
    dense = await inkFixture();
  const layer = staff.Sam + "_notes",
    hidden = staff.Mei + "_private";
  let words = 0;
  const wordCount = (s) => s.trim().split(/\s+/u).length;
  const analyses = Array.from({ length: Math.min(1000, count) }, (_, i) => ({
    id: analysisFor(i + 1),
    grant_version: "v1",
  }));
  const grants = analyses.flatMap(({ id }, i) =>
    groupsFor(i + 1).map((group_id) => ({ analysis: id, group_id })),
  );
  await atomic(db, async () => {
    await db.query("INSERT INTO people SELECT unnest($1::text[])", [Object.values(staff)]);
    await db.query(
      "INSERT INTO analyses SELECT * FROM jsonb_populate_recordset(null::analyses,$1)",
      [JSON.stringify(analyses)],
    );
    await db.query("INSERT INTO grants SELECT * FROM jsonb_populate_recordset(null::grants,$1)", [
      JSON.stringify(grants),
    ]);
  });
  for (let base = 1; base <= count; base += 500) {
    const pages = [],
      layers = [],
      items = [],
      revisions = docs.map(() => []);
    for (let n = base; n <= count && n < base + 500; n++) {
      const page = "p" + String(n).padStart(5, "0"),
        analysis = analysisFor(n);
      const title = n === 4 ? titleHit : "Test report " + (n % 400),
        ink = n === 99 || n % 10000 === 0;
      const t = n === 37 ? 3 : n === 27 ? 2 : n === 41 ? 4 : ink || n % 50 === 0 ? 0 : 1;
      const doc = docs[t],
        latest = doc.id;
      pages.push({
        id: page,
        analysis,
        title,
        latest,
        edited_at: stamp + n,
        version: randomUUID(),
      });
      revisions[t].push(page);
      if (n === 41) revisions[2].push(page);
      words += wordCount(title) + doc.blocks.reduce((total, line) => total + wordCount(line), 0);
      layers.push({
        page,
        id: layer,
        author: staff.Sam,
        label: "Sam",
        audience: "shared",
        name: "Notes",
        folded: "notes",
        version: "v1",
        created: stamp + n,
        retained: 0,
        removed: false,
      });
      for (let j = 0; j < 4; j++) {
        const phrase = n === 13 && j === 1 ? repeated : text();
        words += wordCount(phrase);
        const item = box(layer + "_" + j, phrase, j);
        items.push({ page, layer, id: item.id, version: "v1", position: j, data: item });
      }
      if (ink)
        dense.forEach((item, i) => {
          const id = layer + "_" + item.id;
          items.push({ page, layer, id, version: "v1", position: i + 4, data: { ...item, id } });
        });
      if (n === 27 || n === 42 || n === 48) {
        const removed = n === 48;
        layers.push({
          page,
          id: hidden,
          author: staff.Mei,
          label: "Mei",
          audience: removed ? "shared" : "private",
          name: "Draft",
          folded: "draft",
          version: "v1",
          created: stamp + n,
          retained: 0,
          removed,
        });
        const item = box(hidden + "_secret", "Dolphin confidential", 0);
        items.push({ page, layer: hidden, id: item.id, version: "v1", position: 0, data: item });
      }
    }
    await atomic(db, async () => {
      await db.query("INSERT INTO pages SELECT * FROM jsonb_populate_recordset(null::pages,$1)", [
        JSON.stringify(pages),
      ]);
      for (const [i, ids] of revisions.entries()) {
        if (!ids.length) continue;
        await insertReports(db, ids, docs[i]);
      }
      await db.query("INSERT INTO layers SELECT * FROM jsonb_populate_recordset(null::layers,$1)", [
        JSON.stringify(layers),
      ]);
      await db.query("INSERT INTO items SELECT * FROM jsonb_populate_recordset(null::items,$1)", [
        JSON.stringify(items),
      ]);
      await db.query(
        "INSERT INTO events(analysis,page,viewer,stamp) SELECT analysis,id,'',version FROM pages WHERE id=ANY($1::text[]) ORDER BY id",
        [pages.map((p) => p.id)],
      );
    });
  }
  if (denied)
    await atomic(db, async () => {
      const ids = Array.from({ length: denied }, (_, n) => "no" + n);
      await db.query("INSERT INTO analyses VALUES('Denied','v1')");
      await db.query(
        `INSERT INTO pages SELECT id,'Denied','Dolphin outside','denied',$2::bigint+n,'stamp-'||id
        FROM unnest($1::text[]) WITH ORDINALITY AS x(id,n)`,
        [ids, stamp + count],
      );
      await insertReports(db, ids, docs[5]);
      await db.query(
        "INSERT INTO events(analysis,page,viewer,stamp) SELECT analysis,id,'',version FROM pages WHERE analysis='Denied' ORDER BY id",
      );
    });
  const built = performance.now();
  const { fragments } = await rebuild();
  const indexMs = performance.now() - built;
  await db.query("ANALYZE");
  const actual = await one(
    db,
    "SELECT count(DISTINCT p.id)::int AS n,count(*)::int AS memberships FROM pages p JOIN grants g ON g.analysis=p.analysis WHERE group_id IN ($1,$2)",
    dynamics,
    testGroup,
  );
  assert.equal(actual.n, count);
  assert(Number(actual.memberships) > count);
  const projected = await one(
    db,
    `SELECT sum(1+length(f.display)-length(replace(f.display,' ','')))::int AS n FROM fragments f JOIN pages p ON f.page=p.id
    LEFT JOIN layers l ON f.page=l.page AND f.layer=l.id WHERE p.analysis<>'Denied' AND (f.layer IS NULL OR l.audience='shared')`,
  );
  assert.equal(projected.n, words);
  assert(Math.abs(words / count - 500) < 6);

  assert.ok(fragments > count);
  return {
    seed,
    active: count,
    denied,
    words,
    memberships: Number(actual.memberships),
    fragments,
    indexMs,
    buildMs: performance.now() - start,
  };
}
