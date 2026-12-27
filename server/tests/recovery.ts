import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readdir, stat } from "node:fs/promises";
import { join, dirname } from "node:path";
import { snapshot, recover, trustedCheckpoint } from "../src/repo/backup";
import { replaceGrants } from "../src/repo/operators";
import { meta, one, openStore, type Store } from "../src/repo/store";
import { pageView } from "../src/repo/views";
import { search } from "../src/repo/search";
import { isolated } from "./databases";
import { dynamics, tenant } from "./directory";
import { withRepository } from "./permissions";
import { profileIndex } from "./metrics";
import { reader, seedRepository, replaceMarkdown, hitKey, verifyHits } from "./workload";

// The snapshot precedes a report correction and a grant withdrawal. Compare
// complete reader-visible rows as well as the independently expected IDs.
async function observations(db: Store) {
  const result = [];
  const ids = {
    Sam: ["p00027", "p00004"],
    Mei: ["p00042", "p00013"],
    Both: ["p00027", "p00013", "p00004"],
    Jo: [],
  };
  for (const who of ["Sam", "Mei", "Both", "Jo"] as const) {
    const viewer = reader(who);
    for (const query of ["Dolphin", "olph"]) {
      const answer = await search(db, viewer, { query });
      assert.equal(answer.after, null);
      assert.deepEqual(
        answer.rows.map((h) => h.id),
        ids[who],
      );
      if (who === "Both") verifyHits(answer, true);
      if (who === "Mei")
        assert.deepEqual(hitKey(answer.rows[0]!), ["p00042", "note", null, "Dolphin confidential"]);
      result.push(answer);
    }
    if (who === "Mei" || who === "Jo")
      await assert.rejects(pageView(db, viewer, "p00027"), { code: "missing" });
    else result.push(await pageView(db, viewer, "p00027"));
    if (who !== "Jo") {
      const page = await pageView(db, viewer, "p00042");
      assert.equal(
        page!.layers.filter((l) => l.audience === "private").length,
        who === "Mei" ? 1 : 0,
      );
      result.push(page);
    }
  }
  return result;
}

async function rehearse(database: string, history: string) {
  const fixture = await seedRepository(database, history);
  const settings = { database, history, tenant },
    dir = join(dirname(history), "snapshot");
  const started = performance.now();
  const saved = await snapshot(settings, dir);
  const snapshotMs = performance.now() - started;
  const files = await Promise.all((await readdir(dir)).map((name) => stat(join(dir, name))));
  const bytes = files.reduce((sum, f) => sum + f.size, 0);
  const db = await openStore(database, tenant, "write");
  let epoch, before;
  try {
    epoch = (await meta(db)).epoch;
    await replaceMarkdown(db, history);
    await replaceGrants(
      db,
      history,
      { actor: "operator/grants", tenant, publish: false, grants: true },
      { analysis: "R-0027", epoch, expected: "v1", mutation: randomUUID(), groups: [dynamics] },
    );
    before = await observations(db);
  } finally {
    await db.end();
  }
  const trusted = await trustedCheckpoint(settings);
  const target = await isolated();
  try {
    const start = performance.now();
    const restored = await recover({ ...settings, database: target.database }, dir, trusted);
    const restoreMs = performance.now() - start;
    assert.equal(restored.replayed, 2);
    const copy = await openStore(target.database, tenant, "read");
    try {
      assert.notEqual((await meta(copy)).epoch, epoch);
      assert.equal(
        (await one(copy, "SELECT count(*)::int AS pages FROM pages"))!.pages,
        fixture.active + fixture.denied,
      );
      assert.deepEqual(await observations(copy), before);
      return {
        fixture,
        saved,
        bytes,
        snapshotMs,
        restored,
        restoreMs,
        after: await profileIndex(copy),
      };
    } finally {
      await copy.end();
    }
  } finally {
    await target.drop();
  }
}
if (import.meta.main) console.log(JSON.stringify(await withRepository(rehearse), null, 2));
