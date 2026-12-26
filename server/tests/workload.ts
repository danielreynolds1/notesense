import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createTextBox } from "../../web/src/model/text";
import { createPage, type Page } from "../../web/src/model/page";
import { encodePage, encodeItem } from "../../web/src/storage/document";
import { validateRevision } from "../../web/src/storage/background";
import { passiveContent } from "../../web/src/importer/passive";
import { layout } from "../../web/src/importer/layout";
import { printed, readable } from "../../web/src/importer/readable";
import { pack } from "../../web/src/sync/content";
import type { DocumentRevision, Source } from "../../web/src/model/background";
import { densePage } from "../../web/tests/benchmark/workload";
import { illustrated } from "../../web/tests/fixtures/documentPage";
import {
  chunkBytes,
  type ObjectRef,
  type Manifest,
  type Payloads,
  type Hit,
} from "../../web/src/sync/protocol";
import { identity, transaction, type Db, openLibrary } from "../src/database";
import { project, checkIndex } from "../src/projection";
import { signal, publish } from "../src/publication";
import { current, storeRevision } from "../src/pages";
import { stage } from "../src/uploads";
import { search } from "../src/search";
import { library } from "./pages";
import { create, write, white } from "./writes";

export { openLibrary, search };
export const seed = 20261226;
export const expected: [string, Hit["field"]][] = [
  ["p00037", "worksheet"],
  ["p00027", "worksheet"],
  ["p00013", "note"],
  ["p00004", "title"],
];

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
    Array.from({ length: 124 }, () => {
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

async function template(doc: DocumentRevision) {
  const { edition, objects } = await pack("template", doc, () => randomUUID());
  const text = readable(doc.source, printed(doc.layout));
  return { edition, objects, text, regions: doc.layout.regions };
}

// Bulk-load ordinary synthetic pages through the same canonical storage and
// projection routines. The special editions use the full publication path.
function insert(
  db: Db,
  page: Page,
  title: string,
  time: number,
  doc?: Awaited<ReturnType<typeof template>>,
) {
  const id = page.id,
    mutation = "seed-" + id;
  const items: Payloads = [];
  const full = encodePage({ page, title }, (note, layer) => {
    items.push([layer, encodeItem(note)]);
    return [note.id, mutation] as const;
  });
  const own = (file: ObjectRef) => ({ ...file, id: id + "-" + file.id });
  const background = doc
    ? [
        {
          ...doc.edition,
          layout: own(doc.edition.layout),
          source: { ...doc.edition.source, file: own(doc.edition.source.file) },
          assets: doc.edition.assets.map((asset) => ({ ...asset, file: own(asset.file) })),
        },
      ]
    : [];
  const manifest: Manifest = {
    ...full,
    formatVersion: doc ? 2 : 1,
    page: { ...full.page, background },
  };
  const sequence = signal(db, id, 1, "create", time, null);
  storeRevision(
    db,
    {
      id,
      title,
      sequence,
      version: randomUUID(),
      editedAt: time,
      revision: 1,
      generation: 1,
      expiresAt: null,
    },
    manifest,
    mutation,
    items,
    background,
  );
  if (doc) {
    for (const r of doc.regions)
      db.prepare("INSERT INTO anchors VALUES(?,?,?,?)").run(
        id,
        doc.edition.id,
        r.key,
        JSON.stringify(r.bounds),
      );
    for (const { upload, bytes } of doc.objects)
      db.prepare("INSERT INTO resources VALUES(?,?,?,?,?,?,?,NULL,?)").run(
        id + "-" + upload.id,
        id,
        upload.edition,
        upload.kind,
        upload.bytes,
        upload.digest,
        bytes,
        id,
      );
  }
  project(db, manifest, items, doc?.text);
}

export function attach(db: Db, id: string, revision: DocumentRevision, time = Date.now()) {
  return pack(id, revision, () => randomUUID()).then(({ edition, objects }) => {
    for (const { bytes, upload } of objects)
      for (let i = 0; i < bytes.length; i += chunkBytes)
        stage(db, upload, i / chunkBytes, bytes.subarray(i, i + chunkBytes), time);
    return write(identity(db).epoch, id, current(db, id)!.version, {
      formatVersion: 2,
      layers: [],
      append: [edition],
    });
  });
}

export async function replaceMarkdown(db: Db) {
  return publish(db, await attach(db, "p00037", accepted("markdown", "Orca", "second")));
}

export function verifyCases(db: Db, replaced: boolean) {
  const wanted = replaced ? expected.slice(1) : expected;
  for (const query of ["Dolphin", "olph"]) {
    const match = search(db, { query });
    assert.deepEqual(
      match.rows.map((row) => [row.id, row.field]),
      wanted,
    );
    for (const row of match.rows)
      assert.equal(
        row.edition,
        row.field === "worksheet" ? "first" : undefined,
        "wrong search edition",
      );
    assert.equal(match.after, null);
    const direct = db
      .prepare(
        `SELECT DISTINCT f.page FROM fragments f JOIN pages p ON p.id=f.page WHERE p.expiresAt IS NULL AND instr(lower(display),?)>0 ORDER BY p.editedAt DESC,f.page`,
      )
      .all(query.toLowerCase());
    assert.deepEqual(
      direct.map((row) => row.page),
      wanted.map((row) => row[0]),
    );
  }
}

export async function seedLibrary(root: string, owner?: string, count = 50000) {
  const db = owner ? openLibrary(root, owner) : library(root).db;
  try {
    assert.equal(
      db.prepare("SELECT count(*) AS n FROM pages").get()!.n,
      0,
      "Use a new disposable library",
    );
    const start = performance.now();
    const { epoch } = identity(db);
    const text = vocabulary();
    const stamp = 1700000000000;
    const special = new Map<string, Page>();
    const documents = [
      await template(accepted("html", "temperature", "one", true)),
      await template(accepted("markdown", "pressure", "one")),
    ];
    const dense = densePage();
    for (let base = 1; base <= count; base += 100) {
      transaction(db, () => {
        for (let n = base; n < base + 100 && n <= count; n++) {
          const id = "p" + String(n).padStart(5, "0");
          const boxes = Array.from({ length: 4 }, (_, j) => {
            const phrase =
              (n === 13 && j === 1 ? "bottlenosedolphins bottlenosedolphin " : "") + text();
            return createTextBox(
              "box" + j,
              { left: -260, right: 260, top: j * 380, bottom: j * 380 + 360 },
              {
                type: "doc",
                content: [
                  {
                    type: "paragraph",
                    attrs: { align: "left" },
                    content: [{ type: "text", text: phrase }],
                  },
                ],
              },
            );
          });
          const ink = n % 10000 === 0 || n === 99;
          const page: Page = {
            ...createPage(id, "text"),
            layers: [
              { id: "text", name: "Explanations", visible: true, locked: false, items: boxes },
              ...(ink ? dense.layers : []),
            ],
          };
          if ([27, 37, 41].includes(n)) {
            special.set(id, page);
            continue;
          }
          const title = n === 4 ? "Dolphin sightings" : "Class notes " + (n % 400);
          const doc = ink ? documents[0] : n % 50 === 0 ? documents[(n / 50) % 2] : undefined;
          insert(db, page, title, stamp + n, doc);
        }
      });
    }
    for (const [id, page] of special) {
      const doc = accepted(
        id === "p00037" ? "markdown" : "html",
        "Dolphin",
        "first",
        id === "p00027",
      );
      const time = stamp + Number(id.slice(1));
      const request = await create(
        db,
        epoch,
        {
          page: { ...page, background: { kind: "document", revisions: [doc] } },
          title: "Class notes",
        },
        time,
      );
      await publish(db, request, time);
      if (id === "p00041")
        await publish(
          db,
          await attach(db, id, accepted("html", "Whale", "second"), time + 1),
          time + 1,
        );
    }
    // Exercise a real illustrated worksheet with the dense, editable strokes.
    const chart = {
      ...dense,
      id: "dense-control",
      background: {
        kind: "document" as const,
        revisions: [accepted("html", "Chart", "one", true)],
      },
    };
    const chartPage = await publish(
      db,
      await create(db, epoch, { page: chart, title: "Illustrated atlas" }, stamp),
      stamp,
    );
    await publish(db, write(epoch, chartPage.id, chartPage.version, null, "trash"));
    const trash = await publish(db, write(epoch, "trash", null, white("Dolphin")));
    await publish(db, write(epoch, trash.id, trash.version, null, "trash"));
    const other = library(root, "control");
    try {
      await publish(other.db, write(other.epoch, "other", null, white("Dolphin")));
    } finally {
      other.db.close();
    }
    const buildMs = performance.now() - start;
    const active = db.prepare("SELECT count(*) AS n FROM pages WHERE expiresAt IS NULL").get()!.n;
    assert.equal(active, count);
    const words = db
      .prepare("SELECT sum(1+length(display)-length(replace(display,' ',''))) AS n FROM fragments")
      .get()!.n;
    assert(Math.abs(Number(words) / count - 500) < 5);
    checkIndex(db);
    verifyCases(db, false);
    return {
      owner: identity(db).owner,
      seed,
      active: Number(active),
      words: Number(words),
      buildMs,
    };
  } finally {
    db.close();
  }
}
