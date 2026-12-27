import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { readFile, writeFile, unlink, readdir } from "node:fs/promises";
import { snapshot, recover, trustedCheckpoint } from "../src/repo/backup";
import { openStore, meta, one, type Store } from "../src/repo/store";
import { verifyData } from "../src/repo/verify";
import { recordName } from "../src/repo/journal";
import { changes, list, pageView, readResource } from "../src/repo/views";
import { search } from "../src/repo/search";
import { annotate } from "../src/repo/edits";
import { repositoryServer } from "../src/repo/server";
import { temporary } from "./helpers";
import { isolated } from "./databases";
import { reader } from "./repository-fixture";
import { published, create, items, note, sam, secret, mei } from "./published";
import { tenant, testGroup, login } from "./directory";

async function authorisedData(db: Store) {
  const all = [];
  for (const person of ["Sam", "Mei", "Both", "Jo"] as const) {
    const v = reader(person),
      heads = (await list(db, v)).rows;
    const view = pageView(db, v, "vib");
    if (person === "Sam" || person === "Jo") {
      await assert.rejects(view, { code: "missing" });
      assert.deepEqual(heads, []);
      await assert.rejects(readResource(db, v, "vib", "old", "layout"), { code: "missing" });
      all.push(null);
      continue;
    }
    const page = (await view)!;
    const files = [];
    for (const r of page.revisions) files.push(await readResource(db, v, page.id, r.id, "chart"));
    const matches = [];
    for (const query of ["Shared", "Removed", "Calibration", "Revised", "Initial", "Secret"])
      matches.push((await search(db, v, { query })).rows);
    assert.deepEqual(
      matches.map((r) => r.length),
      [1, 0, person === "Mei" ? 1 : 0, 1, 0, 0],
    );
    all.push({ heads, page, files, matches });
  }
  return all;
}
test("online snapshot stays coherent across publication and edits, replay respects revocation, removals and private restoration", async (t) => {
  const { database, history, s, m, first, report, db, dir, grants, request } = await published(t);
  const settings = { database, history, tenant },
    out = join(temporary(t), "backup");
  const shared = await s.change(create(sam));
  const base = await s.change(
    items(sam, shared, [note(sam, "Shared"), note(sam, "Removed", "remove")]),
  );
  const only = await s.change(create(secret, "private", "Secret"));
  await s.change(items(secret, only, [note(secret, "Secret")]));
  const mine = await m.change(create(mei, "private", "Personal"));
  const prior = await m.change(items(mei, mine, [note(mei, "Calibration")]));
  const start = await meta(db);
  const snap = await snapshot(settings, out, async () => {
    await Promise.all([
      report("Revised", first),
      s.change(items(sam, base, [], [sam + "_remove"])),
    ]);
    const removed = await m.change({ kind: "remove", id: mei, base: prior });
    await m.change({ kind: "restore", id: mei, base: removed });
    await grants([testGroup]);
  });
  assert.equal(snap.position, start.position);
  assert.equal(snap.resources, 2);
  for (const file of await readdir(out)) {
    const content = await readFile(join(out, file), "utf8");
    for (const token of [
      s.user.session.csrf,
      s.user.session.context,
      ...Object.values(s.user.cookies),
    ])
      assert(!content.includes(token));
  }
  const trusted = await trustedCheckpoint(settings);
  const target = await isolated();
  try {
    const before = await authorisedData(db);
    const since = (await changes(db, reader("Mei"))).since;
    const restored = await recover({ ...settings, database: target.database }, out, trusted);
    assert.equal(restored.replayed, 5);
    const copy = await openStore(target.database, tenant, "write");
    try {
      assert.notEqual((await meta(copy)).epoch, start.epoch);
      assert.deepEqual(await authorisedData(copy), before);
      await assert.rejects(changes(copy, reader("Mei"), since), { code: "cursor" });
      assert(!(await one(copy, "SELECT 1 FROM receipts")));
      await assert.rejects(annotate(copy, history, reader("Mei"), "vib", request([create(mei)])), {
        code: "epoch",
      });
    } finally {
      await copy.end();
    }
    const service = await repositoryServer({
      ...settings,
      database: target.database,
      readOnly: true,
      provider: dir.provider,
    });
    try {
      dir.config.person = "Mei";
      assert.equal(
        (await service.inject({ url: "/api/v2/session", cookies: m.user.cookies })).json().session,
        null,
      );
      const user = await login(service);
      const who = { headers: user.headers, cookies: user.cookies };
      const view = await service.inject({ ...who, url: "/api/v2/pages/vib" });
      assert.equal(view.statusCode, 200);
      assert.equal(view.json().revisions.length, 2);
      const edit = await service.inject({
        ...who,
        method: "POST",
        url: "/api/v2/pages/vib/commits",
        payload: request([create(mei)]),
      });
      assert.equal(edit.statusCode, 503);
    } finally {
      await service.close();
    }
  } finally {
    await target.drop();
  }
});
test("recovery requires consecutive revisions and the latest published head", async (t) => {
  const { db, first, report } = await published(t);
  const second = await report("Correction", first);
  await verifyData(db);
  await db.query("UPDATE pages SET latest=$1 WHERE id='vib'", [first]);
  await assert.rejects(verifyData(db), { code: "unavailable" });
  await db.query("UPDATE pages SET latest=$1 WHERE id='vib'", [second]);
  await db.query(
    `UPDATE reports SET ordinal=3,descriptor=jsonb_set(descriptor,'{ordinal}','3')
      WHERE page='vib' AND id=$1`,
    [second],
  );
  await assert.rejects(verifyData(db), { code: "unavailable" });
});

test("restore refuses a missing journal segment, wrong lineage, missing image or digest failure without serving an incomplete copy", async (t) => {
  const { database, history, s, db } = await published(t);
  const config = { database, tenant, history },
    dir = join(temporary(t), "snap");
  const snap = await snapshot(config, dir);
  await s.change(create(sam));
  const trusted = await trustedCheckpoint(config),
    state = await meta(db);
  const file = join(dir, "resources.jsonl"),
    data = await readFile(file, "utf8");
  const entry = join(history, recordName(snap.position + 1)),
    record = await readFile(entry);
  async function reject() {
    const target = await isolated();
    try {
      await assert.rejects(recover({ ...config, database: target.database }, dir, trusted));
      await assert.rejects(openStore(target.database, tenant, "read"));
    } finally {
      await target.drop();
    }
  }
  await assert.rejects(recover(config, dir, { ...trusted, lineage: "wrong" }));
  await assert.rejects(recover(config, dir, trusted), { code: "unsupported" });
  await unlink(entry);
  await reject();
  await writeFile(entry, record);
  await writeFile(file, data.split("\n").slice(1).join("\n"));
  await reject();
  await writeFile(file, data.replace(/"digest":"[a-f0-9]+"/, '"digest":"wrong"'));
  await reject();
  assert.deepEqual(await meta(db), state);
  assert.equal((await s.view()).layers.length, 1);
});
test("operator CLI backs up, checkpoints and restores into a separate PostgreSQL database", async (t) => {
  const { database, history, s, grants } = await published(t);
  await s.change(create(secret, "private"));
  const target = await isolated(),
    dir = temporary(t);
  const env = {
    ...process.env,
    NOTESENSE_DATABASE_URL: database,
    NOTESENSE_HISTORY: history,
    NOTESENSE_RESTORE_URL: target.database,
    NOTESENSE_TENANT: tenant,
  };
  const run = (...args: string[]) =>
    promisify(execFile)(process.execPath, ["dist/src/admin.js", ...args], { env });
  const out = join(dir, "backup"),
    checkpoint = join(dir, "trusted");
  try {
    await run("backup", out);
    await grants([testGroup]);
    await run("checkpoint", checkpoint);
    const { stdout } = await run("restore", out, checkpoint);
    assert.equal(JSON.parse(stdout).replayed, 1);
    const recovered = await openStore(target.database, tenant, "read");
    try {
      assert.deepEqual((await list(recovered, reader("Sam"))).rows, []);
      assert.equal((await pageView(recovered, reader("Mei"), "vib"))!.layers.length, 0);
    } finally {
      await recovered.end();
    }
    await assert.rejects(run("restore", out, checkpoint));
  } finally {
    await target.drop();
  }
});
