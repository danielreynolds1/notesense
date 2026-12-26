import assert from "node:assert/strict";
import { cpus, totalmem, release } from "node:os";
import {
  expected,
  openLibrary,
  search,
  seedLibrary,
  verifyCases,
} from "../../../server/dist/tests/workload.js";
import { profileIndex } from "../../../server/dist/tests/measure.js";
import {
  launch,
  session,
  signed,
  openPanel,
  refreshSync,
  waitForStorage,
} from "../connected/fixture.mjs";
import { profile } from "./searchDriver.mjs";
import { distribution, reference, summarize } from "./searchTrace.mjs";

export function rareStep(query, replaced = false) {
  return [
    query,
    expected
      .slice(replaced ? 1 : 0)
      .map(([id, field]) => [id, field, field === "worksheet" ? "first" : null]),
  ];
}

export function step(db, query, page = 0) {
  let after = null,
    rows;
  for (let n = 0; n <= page; n++) {
    assert.ok(!n || after, "Ran out of benchmark pages");
    ({ rows, after } = search(db, { query, ...(after && { after }) }));
  }
  return [query, rows.map((r) => [r.id, r.field, r.edition ?? null]), { continuation: page > 0 }];
}

export async function completeCatalogue(page, name, count, version) {
  await waitForStorage(
    () =>
      page.evaluate(
        async ({ name, count, version }) => {
          const get = (r) =>
            new Promise((resolve, reject) => {
              r.onsuccess = () => resolve(r.result);
              r.onerror = () => reject(r.error);
            });
          if (!(await indexedDB.databases()).some((db) => db.name === name)) return false;
          const db = await get(indexedDB.open(name));
          try {
            const tx = db.transaction(["sync", "heads"]);
            const p = await get(tx.objectStore("sync").get("progress"));
            if (
              p?.phase !== "changes" ||
              p.pass !== null ||
              (await get(tx.objectStore("heads").count())) !== count + 2
            )
              return false;
            return (
              !version || (await get(tx.objectStore("heads").get("p00037")))?.version === version
            );
          } finally {
            db.close();
          }
        },
        { name, count, version },
      ),
    "all " + count + " active pages, both Trash entries and the latest sync cursor",
    60000,
  );
}

export async function start(cleanup, count = 50000) {
  const { device, data, app } = await launch({ after: (f) => cleanup.push(f) });
  const first = await signed(device);
  const { owner } = await session(first.page);
  await first.context.close();
  console.error("Building the authenticated disk fixture · " + count + " active pages");
  const fixture = await seedLibrary(data, owner, count);
  const db = openLibrary(data, owner);
  cleanup.push(() => db.close());
  const initial = profileIndex(db);
  verifyCases(db, false);
  const then = performance.now();
  await app.restart();
  const restartMs = performance.now() - then;
  const opened = performance.now();
  const viewport = { width: 1440, height: 1000 };
  const { page, name, context } = await signed(() => device({ viewport }));
  await completeCatalogue(page, name, count);
  const onboardingMs = performance.now() - opened;
  await openPanel(page);
  const account = await session(page);
  assert.equal(account.owner, owner);
  const driver = await profile(page);
  const info = {
    hardware: cpus()[0].model,
    ram: totalmem(),
    os: process.platform + " " + release(),
    node: process.version,
    chromium: context.browser().version(),
    viewport,
    network: reference,
    seed: fixture.seed,
    active: fixture.active,
    words: fixture.words,
    buildMs: fixture.buildMs,
    ...initial,
    restartMs,
    onboardingMs,
  };
  console.error("Full listing loaded · " + fixture.words + " words · " + info.chromium);
  return { db, info, page, driver, name, account, app };
}

export async function calibrate(driver, first) {
  const baseline = await driver.batch([first, first, first]);
  const extra = 90;
  const input = await driver.one(...first, { inputDelay: extra });
  await driver.network(reference.latency + extra);
  const delayed = await driver.one(...first);
  await driver.network();
  const paint = await driver.one(...first, { paintDelay: extra });
  const median = distribution(baseline.map((s) => s.total)).p50;
  assert.ok(input.delay >= extra + 30 && input.total >= median + 50, "Input delay was skipped");
  assert.ok(
    delayed.transport >= reference.latency + extra - 3 && delayed.total >= median + 50,
    "Network delay was skipped",
  );
  assert.ok(paint.paint >= extra && paint.total >= median + 50, "Paint delay was skipped");
  return {
    baselineMs: median,
    extraMs: extra,
    inputMs: input.total,
    networkMs: delayed.total,
    paintMs: paint.total,
    observed: [input.delay, delayed.transport, paint.paint],
  };
}

export async function resync({ page, name, info }, version) {
  await page.getByRole("searchbox").fill("");
  await refreshSync(page);
  await completeCatalogue(page, name, info.active, version);
}

export async function trials(driver, queries, controls) {
  const results = queries.map(() => []);
  const interleaved = controls.map(() => []);
  const warmups = 10;
  for (let i = 0; i < warmups; i++) for (const args of queries) await driver.type(...args);
  for (let base = 0; base < 100; base += 10) {
    const steps = [],
      dest = [];
    for (let i = base; i < base + 10; i++) {
      for (const [n, args] of queries.entries()) {
        steps.push(args);
        dest.push(results[n]);
      }
      const control = i % controls.length;
      steps.push(controls[control]);
      dest.push(interleaved[control]);
    }
    const samples = await driver.batch(steps);
    for (const [n, sample] of samples.entries()) dest[n].push(sample);
    console.error(queries.map(([q]) => q).join(" / ") + " · " + (base + 10) + " trials each");
  }
  for (const samples of results) {
    const observed = summarize(samples);
    assert.ok(
      observed.transport.p50 >= reference.latency - 3,
      "The reference network was not applied",
    );
  }
  return { results, interleaved };
}
