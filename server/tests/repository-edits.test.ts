import test from "node:test";
import assert from "node:assert/strict";
import { published, create, items, mei, note, sam, secret, stroke } from "./published";
import { meta, one } from "../src/repo/store";
import { repositoryServer } from "../src/repo/server";
import { api } from "../../web/src/repository/protocol";
import { login, staff, tenant, testGroup } from "./directory";

for (const samFirst of [true, false]) {
  test(
    "independent authors keep all work across a correction, " +
      (samFirst ? "Sam" : "Mei") +
      " first",
    async (t) => {
      const { s, m, engineer, first, report, db } = await published(t);
      assert.deepEqual(await s.view(), await m.view());
      const [sv, mv] = await Promise.all([s.change(create(sam)), m.change(create(mei))]);
      const a = () => s.change(items(sam, sv, [stroke(sam)]));
      const b = () => m.change(items(mei, mv, [stroke(mei, "table")]));
      await (samFirst ? a : b)();
      const pv = await s.change(create(secret, "private", "Personal"));
      await s.change(items(secret, pv, [note(secret, "Check the sensor mount")]));
      const latest = await report("Correction", first);
      await (samFirst ? b : a)();
      const view = await (await engineer("Both")).view();
      assert.equal(view.latest, latest);
      assert.equal(view.revisions.length, 2);
      assert.deepEqual(view.layers.map((l) => l.author.id).sort(), [staff.Sam, staff.Mei]);
      assert(view.layers.every((l) => l.items.length === 1 && l.name === "Observations"));
      assert.equal((await s.view()).layers.length, 3);
      assert.equal((await one(db, "SELECT count(*)::int AS n FROM pages"))!.n, 1);
      assert.equal((await one(db, "SELECT count(*)::int AS n FROM items"))!.n, 3);
    },
  );
}
test("the entire batch fails for forged authors, structural changes, missing parents and other people's layers", async (t) => {
  const { s, m, db, request } = await published(t);
  const base = await s.change(create(sam)),
    foreign = await m.change(create(mei));
  const before = await s.view(),
    position = (await meta(db)).position;
  const valid = items(sam, base, [note(sam, "Rollback")]);
  for (const extra of [
    { owner: "Mei" },
    { delete: true },
    { report: {} },
    { page: "vib" },
    { author: staff.Mei },
  ]) {
    await s.read("/pages/vib/commits", { ...request([valid]), ...extra }, 400);
  }
  await s.read(
    "/pages/vib/commits",
    { ...request([valid]), edits: [{ ...valid, author: staff.Sam }] },
    400,
  );
  await s.save([valid, { kind: "remove", id: mei, base: foreign }], 404);
  await s.save([valid, { kind: "rename", id: mei, base: foreign, name: "Other" }], 404);
  await s.save([valid, items(mei, foreign, [stroke(mei)])], 404);
  await s.save([items(sam, base, [stroke(mei)])], 400);
  await s.save([items(sam, base, [], ["missing"])], 404);
  await s.save([create(secret, "private", "OBSERVATIONS")], 400);
  await s.save([create(secret, "private", "Background")], 400);
  await s.save([create(staff.Mei + "_foreign")], 400);
  await s.save(
    [items(sam, base, [{ ...stroke(sam), binding: { reference: "another", key: "bearing-rms" } }])],
    404,
  );
  await s.save(
    [
      items(sam, base, [
        { ...stroke(sam), binding: { reference: before.latest, key: "nonexistent" } },
      ]),
    ],
    400,
  );
  assert.deepEqual(await s.view(), before);
  assert.equal((await meta(db)).position, position);
  assert(!(await one(db, "SELECT 1 FROM fragments WHERE field='note'")));
});
test("same-authored layer conflicts, authorised retries after restart and withdrawn grants", async (t) => {
  const { s, m, database, history, dir, app, db, request } = await published(t);
  const base = await s.change(create(sam)),
    accepted = request([items(sam, base, [stroke(sam)])], "lost");
  const receipt = (await s.read("/pages/vib/commits", accepted)).json();
  const version = receipt.versions[0][1];
  const conflict = await s.read(
    "/pages/vib/commits",
    request([items(sam, base, [stroke(sam, "new")])]),
    409,
  );
  assert.deepEqual(conflict.json(), { code: "stale" });
  await s.change({ kind: "rename", id: sam, name: "Circle", base: version });
  await m.change(create(mei));
  await app.close();
  const restart = await repositoryServer({ database, history, provider: dir.provider, tenant });
  t.after(() => restart.close());
  dir.config.person = "Sam";
  const user = await login(restart);
  const replay = (payload: object) =>
    restart.inject({
      url: api + "/pages/vib/commits",
      method: "POST",
      headers: user.headers,
      cookies: user.cookies,
      payload,
    });
  assert.deepEqual((await replay(accepted)).json(), receipt);
  assert.deepEqual((await replay({ ...accepted, edits: [create(secret)] })).json(), {
    code: "replay",
  });
  assert.deepEqual((await replay({ ...accepted, epoch: "old" })).json(), { code: "epoch" });
  assert.equal((await one(db, "SELECT count(*)::int AS n FROM items"))!.n, 1);
  assert.equal((await one(db, "SELECT count(*)::int AS n FROM layers"))!.n, 2);
  dir.groups.Sam = [];
  assert.deepEqual((await replay(accepted)).json(), { code: "missing" });
});
test("an acknowledged revocation fences the next mutation, including an existing receipt", async (t) => {
  const { s, m, grants } = await published(t);
  const first = create(sam);
  const [v] = (await s.save([first], 200, "prior")).versions;
  await grants([testGroup]);
  await s.save([first], 404, "prior");
  await s.save([items(sam, v![1], [stroke(sam)])], 404);
  assert.deepEqual((await m.view()).layers[0]!.items, []);
});
test("remove, restore and reorder retain private authorship, attachments, omitted items and colleague saves", async (t) => {
  const { s, m, first, db } = await published(t);
  const a = note(secret, "Check"),
    b = stroke(secret),
    c = { ...stroke(secret, "bound"), binding: { reference: first, key: "bearing-rms" } };
  let base = await s.change(create(secret, "private", "Mine"));
  base = await s.change(items(secret, base, [a, b, c]));
  base = await s.change(items(secret, base, [c], [a.id]));
  assert.deepEqual(
    (await s.view()).layers[0]!.items.map(([id]) => id),
    [c.id, b.id],
  );
  base = await s.change(items(secret, base, [a]));
  base = await s.change({ kind: "remove", id: secret, base });
  assert.equal((await s.view()).layers.length, 0);
  assert(!(await one(db, "SELECT 1 FROM fragments WHERE field='note'")));
  await m.save([{ kind: "restore", id: secret, base }], 404);
  const other = await m.change(create(mei));
  await m.change(items(mei, other, [stroke(mei)]));
  const before = await m.view();
  await s.change({ kind: "restore", id: secret, base });
  const current = await s.view();
  const restored = current.layers.find((l) => l.id === secret)!;
  assert.equal(restored.audience, "private");
  assert.equal(restored.author.id, staff.Sam);
  const result = (
    await s.read("/pages/vib/items", {
      version: current.version,
      items: restored.items.map(([id]) => [secret, id]),
    })
  ).json();
  assert.deepEqual(result, [
    [secret, a],
    [secret, c],
    [secret, b],
  ]);
  assert.deepEqual(await m.view(), before);
});
test("a stroke over 1500 annotations requires only its own new payload", async (t) => {
  const { s, m } = await published(t);
  const initial = await s.change(create(sam));
  const base = await s.change(
    items(
      sam,
      initial,
      Array.from({ length: 1500 }, (_, i) => stroke(sam, String(i))),
    ),
  );
  const before = await m.view(),
    since = (await m.read("/changes")).json().since;
  const mark = stroke(sam);
  const saved = await s.save([{ kind: "items", id: sam, base, put: [[1500, mark]], remove: [] }]);
  const feed = await m.read("/changes?since=" + since);
  assert.deepEqual(
    feed.json().rows.map((r: { id: string }) => r.id),
    ["vib"],
  );
  const current = await m.view();
  assert.deepEqual(current.revisions, before.revisions);
  assert.deepEqual(current.layers[0]!.items.slice(0, -1), before.layers[0]!.items);
  const refresh = await m.read("/pages/vib/refresh", {
    version: before.version,
    layers: [[sam, base]],
  });
  const patch = refresh.json().layers[0];
  assert.equal(patch.retain, 1500);
  assert.deepEqual(patch.items, [current.layers[0]!.items[1500]]);
  const ids = [[sam, mark.id]];
  const batch = await m.read("/pages/vib/items", { version: current.version, items: ids });
  assert.deepEqual(batch.json(), [[sam, mark]]);
  await m.read("/pages/vib/items", { version: before.version, items: ids }, 409);
  const bytes =
    Buffer.byteLength(JSON.stringify(saved)) + feed.rawPayload.length + batch.rawPayload.length;
  t.diagnostic(
    "Receipt, change, item and incremental manifest " +
      (bytes + refresh.rawPayload.length) +
      " bytes including " +
      refresh.rawPayload.length +
      " for the manifest",
  );
  assert(bytes + refresh.rawPayload.length < 3000);
});
