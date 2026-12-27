import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createTextBox } from "../../web/src/model/text";
import { encodeItem, type StoredItem } from "../../web/src/storage/document";
import { validateRevision } from "../../web/src/storage/background";
import type { DocumentRevision, Source } from "../../web/src/model/background";
import type { Hit, Listing } from "../../web/src/repository/protocol";
import { passiveContent } from "../../web/src/importer/passive";
import { layout } from "../../web/src/importer/layout";
import { printed, readable } from "../../web/src/importer/readable";
import { densePage } from "../../web/tests/benchmark/workload";
import { illustrated } from "../../web/tests/fixtures/documentPage";
import { atomic, openStore, meta, digest, one, type Store } from "../src/repo/store";
import { createInfixIndex } from "../src/repo/schema";
import { reconcile } from "../src/repo/journal";
import { install, publish, resources, pack, prepare, approvalFor } from "../src/repo/reports";
import {
  itemFragments,
  insertFragments,
  reportFragments,
  type Fragment,
  checkIndex,
} from "../src/repo/projection";
import { search } from "../src/repo/search";
import { reader } from "./repository-fixture";
import { dynamics, testGroup, staff, tenant } from "./directory";

export { reader, search, openStore, tenant };
export const seed = 20261226;
const repeated = "The bottlenosedolphins swim with a second Dolphin.";
const titleHit = "Dolphin sightings";
export const expected = [
  ["p00037", "report", "first", "Study Dolphin today."],
  ["p00027", "report", "first", "Identify Dolphin here."],
  ["p00013", "note", null, repeated],
  ["p00004", "title", null, titleHit],
] as const;
export const hitKey = (row: Hit) => [row.id, row.field, row.revision ?? null, row.excerpt];
const publisher = { actor: "operator/reports", tenant, publish: true, grants: false };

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
  const word = (v: number) =>
    syllables[v % 48]! + syllables[Math.floor(v / 48) % 48] + syllables[Math.floor(v / 2304) % 48];
  const dictionary = Array.from({ length: 102400 }, (_, i) => word(i));
  return () =>
    Array.from({ length: 123 }, () => {
      const n = next() >>> 2;
      return n % 5 < 2
        ? dictionary[(next() >>> 4) % dictionary.length]
        : common[(next() >>> 8) % common.length];
    }).join(" ");
}

export function accepted(
  format: Source["format"],
  word: string,
  id = "first",
  diagram = false,
): DocumentRevision {
  const image = illustrated().assets[0]!;
  const bytes = Buffer.from(image.bytes).toString("base64");
  const content =
    format === "html"
      ? '<h2>Observation</h2><table><tr><td data-id="Q2">Identify ' +
        word +
        " here.</td></tr></table>" +
        (diagram ? '<img alt="Chart" src="data:image/png;base64,' + bytes + '">' : "")
      : "## Observation\n\n{#Q2}\nStudy **" + word + "** today.";
  const source = {
    format,
    name: "study." + (format === "html" ? "html" : "md"),
    bytes: new TextEncoder().encode(content),
  };
  const parsed = passiveContent(source);
  if (diagram) parsed.images[0]!.node.illustration = image;
  const revision = {
    id,
    source,
    layout: layout(parsed),
    warnings: parsed.warnings,
    assets: diagram ? [image] : [],
  };
  validateRevision(revision);
  return revision;
}

const stamp = 1700000000000;
const analysisFor = (n: number) => "R-" + String(n % 1000).padStart(4, "0");
function groupsFor(n: number) {
  const a = n % 1000;
  if (a === 4) return [dynamics];
  if (a === 13) return [testGroup];
  if (a === 27 || a === 37 || a % 3 === 0) return [dynamics, testGroup];
  return a % 3 === 1 ? [dynamics] : [testGroup];
}
function complete(revision: DocumentRevision) {
  return {
    revision,
    blocks: readable(revision.source, printed(revision.layout)),
    expires: Number.MAX_SAFE_INTEGER,
  };
}
function box(id: string, text: string, index: number): StoredItem {
  return createTextBox(
    id,
    { left: -260, right: 260, top: index * 380, bottom: index * 380 + 360 },
    {
      type: "doc",
      content: [{ type: "paragraph", attrs: { align: "left" }, content: [{ type: "text", text }] }],
    },
  );
}
export async function addDenied(db: Store, start: number, total: number) {
  const doc = complete(accepted("html", "Dolphin", "denied"));
  await atomic(db, async () => {
    await db.query("INSERT INTO analyses VALUES('Denied','v1') ON CONFLICT DO NOTHING");
    for (let n = start; n < total; n++) {
      const target = {
        analysis: "Denied",
        page: "no" + n,
        title: "Dolphin outside",
        head: null,
        grantVersion: "v1",
      };
      await install(db, publisher, { target, ...doc });
    }
  });
}
export function verifyHits(result: Listing<Hit>, replaced: boolean) {
  assert.equal(result.after, null);
  assert.deepEqual(
    result.rows.map(hitKey),
    expected.slice(replaced ? 1 : 0),
    "wrong search identity, order, field, excerpt or revision",
  );
}
export async function verifyCases(db: Store, replaced: boolean) {
  for (const query of ["Dolphin", "olph"]) {
    verifyHits(await search(db, reader("Both"), { query }), replaced);
    const ids = async (who: "Sam" | "Mei" | "Jo") =>
      (await search(db, reader(who), { query })).rows.map((r) => r.id);
    assert.deepEqual(await ids("Sam"), [...(!replaced ? ["p00037"] : []), "p00027", "p00004"]);
    assert.deepEqual(await ids("Mei"), [
      "p00042",
      ...(!replaced ? ["p00037"] : []),
      "p00027",
      "p00013",
    ]);
    assert.deepEqual(await ids("Jo"), []);
  }
}
export async function replaceMarkdown(db: Store, history: string) {
  const target = {
    analysis: analysisFor(37),
    page: "p00037",
    title: "Test report 37",
    head: "first",
    grantVersion: "v1",
  };
  const report = pack(accepted("markdown", "Orca", "second"));
  const approval = approvalFor(target, report);
  const staged = await prepare(target, report, approval, 60000);
  return publish(
    db,
    history,
    publisher,
    { mutation: randomUUID(), epoch: (await meta(db)).epoch, approval },
    staged,
  );
}
// A bulk bootstrap for disposable workloads, never a production import path.
// Use the same approved layouts, canonical item format, projection and triggers.
// Precise hit expectations above are authored separately from the index.
export async function seedRepository(
  database: string,
  history: string,
  count = 50000,
  denied = 1024,
) {
  assert(count >= 100);
  const db = await openStore(database, tenant);
  const start = performance.now();
  try {
    await reconcile(db, history);
    assert.equal(await one(db, "SELECT 1 FROM pages"), undefined);
    const text = vocabulary(),
      dense = densePage().layers.flatMap((l) => l.items.map(encodeItem));
    const docs = [
      complete(accepted("html", "temperature", "one", true)),
      complete(accepted("markdown", "pressure", "one")),
      complete(accepted("html", "Dolphin", "first", true)),
      complete(accepted("markdown", "Dolphin", "first")),
      complete(accepted("html", "Whale", "second")),
    ];
    const layer = staff.Sam + "_notes",
      hidden = staff.Mei + "_private";
    let words = 0;
    const wordCount = (s: string) => s.trim().split(/\s+/u).length;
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
      await db.query("DROP INDEX fragment_infix");
    });
    // Batch the synthetic fixture. Each stored report is a complete approved
    // layout and original source, even when many pages use the same template.
    for (let base = 1; base <= count; base += 500) {
      const pages: {
          id: string;
          analysis: string;
          title: string;
          latest: string;
          edited_at: number;
          version: string;
        }[] = [],
        layers: Record<string, unknown>[] = [],
        items: {
          page: string;
          layer: string;
          id: string;
          version: string;
          position: number;
          data: StoredItem;
        }[] = [],
        fragments: Fragment[] = [];
      const revisions = docs.map(() => [] as string[]);
      for (let n = base; n <= count && n < base + 500; n++) {
        const page = "p" + String(n).padStart(5, "0"),
          analysis = analysisFor(n);
        const title = n === 4 ? titleHit : "Test report " + (n % 400),
          ink = n === 99 || n % 10000 === 0;
        const t = n === 37 ? 3 : n === 27 ? 2 : n === 41 ? 4 : ink || n % 50 === 0 ? 0 : 1;
        const doc = docs[t]!,
          latest = doc.revision.id;
        pages.push({
          id: page,
          analysis,
          title,
          latest,
          edited_at: stamp + n,
          version: randomUUID(),
        });
        revisions[t]!.push(page);
        if (n === 41) revisions[2]!.push(page);
        words += wordCount(title) + doc.blocks.reduce((total, line) => total + wordCount(line), 0);
        fragments.push(...reportFragments(page, title, latest, doc.blocks));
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
          fragments.push(...itemFragments(page, layer, item));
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
          if (!removed) fragments.push(...itemFragments(page, hidden, item));
        }
      }
      await atomic(db, async () => {
        await db.query("INSERT INTO pages SELECT * FROM jsonb_populate_recordset(null::pages,$1)", [
          JSON.stringify(pages),
        ]);
        for (const [i, ids] of revisions.entries()) {
          if (!ids.length) continue;
          const { revision: r, blocks } = docs[i]!,
            ordinal = i === 4 ? 2 : 1;
          const { layout, descriptor } = resources(r, ordinal);
          await db.query(`INSERT INTO reports SELECT unnest($1::text[]),$2,$3,$4,$5,$6,$7,$8,$9`, [
            ids,
            r.id,
            ordinal,
            descriptor,
            JSON.stringify(blocks),
            JSON.stringify(r.layout.regions),
            r.source.bytes,
            r.source.format,
            digest(r.source.bytes),
          ]);
          for (const asset of [{ id: "layout", bytes: layout }, ...r.assets])
            await db.query(`INSERT INTO resources SELECT unnest($1::text[]),$2,$3,$4,$5`, [
              ids,
              r.id,
              asset.id,
              asset.bytes,
              digest(asset.bytes),
            ]);
        }
        await db.query(
          "INSERT INTO layers SELECT * FROM jsonb_populate_recordset(null::layers,$1)",
          [JSON.stringify(layers)],
        );
        await db.query("INSERT INTO items SELECT * FROM jsonb_populate_recordset(null::items,$1)", [
          JSON.stringify(items),
        ]);
        await db.query(
          "INSERT INTO events(analysis,page,viewer,stamp) SELECT analysis,id,'',version FROM pages WHERE id=ANY($1::text[]) ORDER BY id",
          [pages.map((p) => p.id)],
        );
        await insertFragments(db, fragments);
      });
    }
    await addDenied(db, 0, denied);
    const built = performance.now();
    await db.query("SET maintenance_work_mem='256MB'");
    await db.query(createInfixIndex);
    const indexMs = performance.now() - built;
    await db.query("ANALYZE");
    const actual = await one(
      db,
      "SELECT count(DISTINCT p.id)::int AS n,count(*)::int AS memberships FROM pages p JOIN grants g ON g.analysis=p.analysis WHERE group_id IN ($1,$2)",
      dynamics,
      testGroup,
    );
    assert.equal(actual!.n, count);
    assert(Number(actual!.memberships) > count);
    const projected = await one(
      db,
      `SELECT sum(1+length(f.display)-length(replace(f.display,' ','')))::int AS n FROM fragments f JOIN pages p ON f.page=p.id
    LEFT JOIN layers l ON f.page=l.page AND f.layer=l.id WHERE p.analysis<>'Denied' AND (f.layer IS NULL OR l.audience='shared')`,
    );
    assert.equal(projected!.n, words);
    assert(Math.abs(words / count - 500) < 6);
    await checkIndex(db);
    await verifyCases(db, false);
    return {
      seed,
      active: count,
      denied,
      words,
      memberships: Number(actual!.memberships),
      indexMs,
      buildMs: performance.now() - start,
    };
  } finally {
    await db.end();
  }
}
