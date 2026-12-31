import assert from "node:assert/strict";
import test from "node:test";
import { randomUUID, createHash } from "node:crypto";
import { createServer, request } from "node:http";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { join } from "node:path";
import { writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import pg from "pg";
import { service, start } from "./service.mjs";
import { publisher, administrator, testGroup, dynamics } from "./directory.mjs";
import { pipeline } from "./pipeline.mjs";
import { signIn } from "../web/tests/connected/reader.mjs";
import { bearingWithSetup } from "../web/tests/fixtures/bearing.mjs";

const html = bearingWithSetup(),
  md = readFileSync(new URL("../web/tests/fixtures/bearing-vibration.md", import.meta.url));
async function prepare(t, extra) {
  const app = await service(t, extra);
  const db = new pg.Client({ connectionString: app.database });
  await db.connect();
  app.after(() => db.end());
  const second = await app.launch();
  return { app, db, api: pipeline(app), url: second.url };
}
const ids = async (user) =>
  (await user.read("/pages"))
    .json()
    .rows.map((r) => r.id)
    .sort();
test("automatic publication, separate grants, immutable revisions and durable receipts across instances", async (t) => {
  const { app, db, api, url } = await prepare(t);
  const sam = await signIn(app),
    mei = await signIn(app, "Mei"),
    both = await signIn(app, "Both"),
    jo = await signIn(app, "Jo");
  const first = { source: html, key: randomUUID() };
  const missing = { analysis: "VIB-17", epoch: app.env.NOTESENSE_EPOCH, grantVersion: "absent" };
  for (const role of [publisher, administrator]) assert.deepEqual(await api.context(role), missing);
  const v1 = await api.submit(first);
  assert.equal(v1.ordinal, 1);
  assert.deepEqual(await api.submit({ ...first, url }), v1);
  const metadata = await api.metadata({ url });
  assert.equal(metadata.digest, createHash("sha256").update(html).digest("hex"));
  assert.equal(metadata.revision, v1.revision);
  assert.deepEqual((await api.grants()).groups, []);
  assert.deepEqual(await ids(sam), []);
  const prior = (
    await db.query("SELECT id,digest FROM resources WHERE revision=$1 ORDER BY id", [v1.revision])
  ).rows;
  assert.equal(prior.length, 3);
  const { grantVersion: version } = await api.context();
  await api.grant([dynamics], { version, role: publisher, status: 403 });
  const key = randomUUID(),
    groups = [testGroup, dynamics];
  const { grantVersion: grants } = await api.grant(groups, { version, key });
  assert.deepEqual(await api.grant([...groups].reverse(), { version, key, url }), {
    analysis: "VIB-17",
    grantVersion: grants,
  });
  await api.grant([], { version, key, url, status: 409 });
  assert.deepEqual((await api.grants()).groups, [dynamics, testGroup]);
  for (const user of [sam, mei, both]) assert.deepEqual(await ids(user), ["bearing"]);
  assert.deepEqual(await ids(jo), []);
  await sam.read("/pages/bearing/revisions/" + v1.revision + "/resources/source", undefined, 404);
  await sam.read("/management/analyses/VIB-17/pages/bearing/report", undefined, 403);
  const another = pipeline(app, "VIB-17", "test-page");
  await another.submit({ grants });
  assert.deepEqual(await ids(mei), ["bearing", "test-page"]);
  await api.submit({ grants, status: 412 });
  await pipeline(app, "unrelated").submit({ status: 412 });
  assert.equal((await pipeline(app, "unrelated").context()).grantVersion, "absent");
  const correction = {
    source: md,
    type: "text/markdown",
    title: "Corrected",
    revision: v1.revision,
    grants,
    key: randomUUID(),
  };
  const v2 = await api.submit(correction);
  assert.equal(v2.ordinal, 2);
  assert.deepEqual(
    (await db.query("SELECT id,digest FROM resources WHERE revision=$1 ORDER BY id", [v1.revision]))
      .rows,
    prior,
  );
  const last = await api.submit({
    grants,
    revision: v2.revision,
    title: "Final",
    source: "<h1>Final report</h1>",
    url,
  });
  assert.equal(last.ordinal, 3);
  assert.deepEqual(await api.submit({ ...correction, url }), v2);
  assert.deepEqual(await api.submit({ ...first, url }), v1);
  assert.equal((await api.metadata()).revision, last.revision);
  assert.deepEqual(
    (await api.revisions()).rows.map((r) => r.ordinal),
    [3, 2, 1],
  );
  for (const part of [
    { title: "Other" },
    { source: "other" },
    { revision: last.revision },
    { type: "text/html" },
  ])
    assert.equal((await api.submit({ ...correction, ...part, url, status: 409 })).code, "replay");
  await another.submit({ ...correction, status: 409 });
  await api.submit({
    ...correction,
    token: await app.dir.machine(publisher, { roles: [administrator] }),
    status: 403,
  });
  await api.submit({ ...correction, epoch: randomUUID(), status: 409 });
  const text = (await db.query("SELECT display FROM fragments WHERE page='bearing' ORDER BY field"))
    .rows;
  assert.deepEqual(
    text.map((r) => r.display),
    ["Final report", "Final"],
  );
  const audit = await api.audit();
  assert.deepEqual(
    audit.rows.map((r) => r.operation),
    ["correct", "correct", "publish", "grants", "publish"],
  );
  assert.equal(new Set(audit.rows.map((r) => r.actor)).size, 2);
  assert.ok(audit.rows.every((r) => r.accepted > 0 && r.outcome === "accepted"));
  await api.grant([testGroup]);
  assert.deepEqual(await ids(sam), []);
  assert.deepEqual(await ids(both), ["bearing", "test-page"]);
  await api.grant([]);
  for (const user of [mei, both]) assert.deepEqual(await ids(user), []);
  assert.deepEqual((await api.grants()).groups, []);
});
test("competing conditional changes choose one winner and withhold stale receipts", async (t) => {
  const { app, api, url, db } = await prepare(t);
  const v1 = await api.submit();
  const { grantVersion: version } = await api.context();
  const results = await Promise.all(
    [[dynamics], [testGroup]].map((g, i) =>
      api.grant(g, { url: i ? url : app.url, version, status: [200, 412] }),
    ),
  );
  assert.equal(results.filter((r) => r.code === "stale").length, 1);
  const { grantVersion: grants } = await api.grants();
  const common = { revision: v1.revision, grants, status: [200, 412] };
  const [a, b] = await Promise.all([
    api.submit({ ...common, title: "A" }),
    api.submit({ ...common, title: "B", url }),
  ]);
  assert.deepEqual([a, b].map((r) => r.code ?? r.ordinal).sort(), [2, "stale"]);
  const current = await api.metadata();
  assert.equal(current.title, a.code ? "B" : "A");
  const repeat = { revision: current.revision, grants, key: randomUUID() };
  const [first, second] = await Promise.all([api.submit(repeat), api.submit({ ...repeat, url })]);
  assert.deepEqual(first, second);
  assert.equal(first.ordinal, 3);
  await api.grant([dynamics, dynamics], { status: 400 });
  assert.equal((await api.audit()).rows.length, 4);
  assert.equal((await db.query("SELECT * FROM receipts")).rowCount, 4);

  // Generate a history boundary without decoding another fifty identical reports.
  await db.query(`INSERT INTO reports SELECT page,'r'||n,n,descriptor,blocks,regions,source,format,digest,converter,title,warnings
      FROM reports CROSS JOIN generate_series(4,53) n WHERE ordinal=1`);
  const page = await api.revisions();
  assert.equal(page.rows.length, 50);
  assert.equal(page.before, 4);
  const rest = await api.request(publisher, "/pages/bearing/revisions?before=4", { url });
  assert.deepEqual(
    rest.rows.map((r) => r.ordinal),
    [3, 2, 1],
  );
  assert.equal(rest.before, null);
  assert.deepEqual(Object.keys(rest.rows[0]).sort(), [
    "converter",
    "digest",
    "format",
    "ordinal",
    "revision",
    "title",
    "warnings",
  ]);
  for (const end of ["/report", "/revisions"])
    await api.request(administrator, "/pages/bearing" + end, { status: 403 });
  assert.equal(app.dir.config.lookups, 0);
});

test("conversion failures, overload, cancellation and grant change during conversion keep the old publication", async (t) => {
  const { app, db, api } = await prepare(t, { NOTESENSE_UPLOAD_SLOTS: "1" });
  const v1 = await api.submit();
  const { grantVersion: grants } = await api.grant([dynamics]);
  let mode = "pause",
    hold,
    started;
  const gateway = createServer(async (req, res) => {
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      if (mode === "disconnect") return res.destroy();
      if (mode === "malformed") {
        res.writeHead(200, { "content-type": "application/json" });
        return res.end('{"converter":"bogus"}');
      }
      if (mode === "busy") {
        res.writeHead(503);
        return res.end();
      }
      const result = await fetch(app.env.NOTESENSE_CONVERTER_URL + req.url, {
        method: "POST",
        headers: {
          authorization: req.headers.authorization,
          "content-type": "application/octet-stream",
        },
        body: Buffer.concat(chunks),
      });
      const json = await result.json();
      if (mode === "mismatch") json.fragments = ["invisible text"];
      if (mode === "pause") {
        started.resolve();
        await hold.promise;
      }
      res.writeHead(result.status, { "content-type": "application/json" });
      res.end(JSON.stringify(json));
    } catch {
      res.destroy();
    }
  }).listen(0, "127.0.0.1");
  await once(gateway, "listening");
  app.after(() => {
    hold?.resolve();
    gateway.closeAllConnections();
    gateway.close();
  });
  const pod = await app.launch(undefined, {
    NOTESENSE_CONVERTER_URL: "http://127.0.0.1:" + gateway.address().port,
  });
  const upload = {
    url: pod.url,
    source: "<p>After correction</p>",
    title: "Updated",
    revision: v1.revision,
    grants,
  };
  const fast = await start("Converter.Cli", {
    NOTESENSE_CONVERTER_SECRET: app.env.NOTESENSE_CONVERTER_SECRET,
    NOTESENSE_CONVERSION_TIMEOUT_MS: "5",
  });
  app.after(fast.close);
  const limited = await app.launch(undefined, { NOTESENSE_CONVERTER_URL: fast.url });
  await api.submit({ ...upload, url: limited.url, status: 503 });
  for (mode of ["malformed", "busy", "disconnect", "mismatch"]) {
    const error = await api.submit({ ...upload, status: 503 });
    assert.equal(error.code, "unavailable");
  }
  mode = "pause";
  const begin = async (extra = {}) => {
    started = Promise.withResolvers();
    hold = Promise.withResolvers();
    const response = api.submit({ ...upload, ...extra });
    await Promise.race([
      started.promise,
      response.then(() => {
        throw Error("conversion did not pause");
      }),
    ]);
    return { response };
  };
  const controller = new AbortController();
  const stopped = await begin({ signal: controller.signal });
  controller.abort();
  await assert.rejects(stopped.response, { name: "AbortError" });
  await wait(120);
  hold.resolve();
  await wait(100);
  const { response } = await begin({ status: 412 });
  assert.equal((await api.submit({ ...upload, status: 503 })).code, "busy");
  const updated = await api.grant([testGroup]);
  hold.resolve();
  assert.deepEqual(await response, { code: "stale", field: "Grant-Version" });
  assert.equal((await api.metadata()).revision, v1.revision);
  assert.equal((await api.revisions()).rows.length, 1);
  assert.equal((await db.query("SELECT * FROM events")).rowCount, 1);
  assert.deepEqual(
    (await db.query("SELECT display FROM fragments ORDER BY field")).rows.map((r) => r.display),
    ["Dolphin", "Bearing"],
  );
  assert.equal((await api.audit()).rows.length, 3);
  mode = "ok";
  assert.equal((await api.submit({ ...upload, grants: updated.grantVersion })).ordinal, 2);
});
test("malformed requests and interrupted transfers return diagnostics and leave nothing to approve", async (t) => {
  const { app, api, db } = await prepare(t);
  const token = await app.dir.machine(publisher);
  for (const [source, status] of [
    ["", 422],
    ["<img src='https://example.invalid/secret-path'>", 422],
    ["<img src='data:image/png;base64,AQID'>", 422],
    [new Uint8Array([255, 254]), 422],
    ["x".repeat(16 * 1024 * 1024 + 1), 413],
  ]) {
    const error = await api.submit({ token, source, status });
    assert.equal(error.field, "file");
    assert.ok(!JSON.stringify(error).includes("secret-path"));
  }
  await api.submit({ token, type: "application/pdf", status: 415 });
  await api.submit({ token, form: new FormData(), status: 400 });
  for (const key of ["title", "file", "author"]) {
    const form = new FormData();
    form.append("title", "Bearing");
    form.append("file", new Blob([html], { type: "text/html" }), "a.html");
    form.append(key, "untrusted");
    await api.submit({ token, form, status: 400 });
  }
  const path = api.root + api.report;
  const fields = {
    "Repository-Epoch": app.env.NOTESENSE_EPOCH,
    "Idempotency-Key": randomUUID(),
    "Grant-Version": "absent",
    "If-None-Match": "*",
  };
  for (const key of Object.keys(fields)) {
    const headers = { ...fields };
    delete headers[key];
    const body = new FormData();
    body.append("title", "Title");
    body.append("file", new Blob([html], { type: "text/html" }), "x");
    const error = await api.request(publisher, api.report, { token, headers, body, status: 428 });
    assert.equal(error.code, "precondition");
  }
  for (const tag of ["*", 'W/"r1"', '"v1","v2"'])
    await api.request(publisher, api.report, {
      token,
      headers: { ...fields, "If-Match": tag },
      body: "{}",
      status: 400,
    });
  const headers = {
    ...fields,
    authorization: "Bearer " + token,
    "content-type": "multipart/form-data; boundary=partial",
  };
  const req = request(app.url + path, { method: "PUT", headers });
  req.on("error", () => {});
  req.write(
    '--partial\r\nContent-Disposition: form-data; name="file"; filename="upload"\r\nContent-Type: text/html\r\n\r\n<p>unfinished',
  );
  await wait(150);
  req.destroy();
  await wait(100);
  for (const table of [
    "analyses",
    "reports",
    "resources",
    "events",
    "fragments",
    "audit",
    "receipts",
    "outbox",
  ])
    assert.equal((await db.query("SELECT 1 FROM " + table)).rowCount, 0);
  assert.equal((await api.submit()).ordinal, 1);
  await api.request(publisher, "/pages/bearing/revisions?before=NaN", { status: 400 });
  assert(!app.first.logs.includes("secret-path"));
});
test("the operator guide publishes, grants and corrects using curl", async (t) => {
  const app = await service(t);
  const doc = readFileSync(new URL("../backend/publication.md", import.meta.url), "utf8");
  const commands = Array.from(doc.matchAll(/```bash\n([\s\S]*?)```/g), (m) => m[1]);
  assert.equal(commands.length, 3);
  async function credential(role) {
    const p = join(app.root, role);
    await writeFile(p, "Authorization: Bearer " + (await app.dir.machine(role)) + "\n", {
      mode: 0o600,
    });
    return p;
  }
  const run = promisify(execFile);
  const cwd = new URL("../", import.meta.url);
  await run(process.execPath, ["web/tests/fixtures/bearing.mjs", join(app.root, "bearing.html")], {
    cwd,
  });
  await run("bash", ["-c", commands.join("\n")], {
    cwd,
    env: {
      PATH: process.env.PATH,
      WORK: app.root,
      ORIGIN: app.url,
      DYNAMICS: dynamics,
      TEST_GROUP: testGroup,
      PUBLISH_HEADER: await credential(publisher),
      GRANT_HEADER: await credential(administrator),
    },
  });
  assert.equal((await pipeline(app).metadata()).ordinal, 2);
});
