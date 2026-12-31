import { test } from "node:test";
import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import pg from "pg";
import { service } from "./service.mjs";
import { administrator, publisher, staff, dynamics, testGroup, client } from "./directory.mjs";
import { signIn, attempt } from "../web/tests/connected/reader.mjs";

async function sql(t, app) {
  const db = new pg.Client({ connectionString: app.database });
  await db.connect();
  app.after(() => db.end());
  return db;
}
async function until(check) {
  const end = Date.now() + 5000;
  while (!(await check())) {
    if (Date.now() > end) throw new Error("Expected activity never began");
    await wait(15);
  }
}

test("issuer, audience, signature, tenant, state, nonce, PKCE, expiry and origin are mandatory", async (t) => {
  const app = await service(t);
  const db = await sql(t, app);
  const url = app.url;
  const begin = await fetch(url + "/api/v2/sign-in", {
    method: "POST",
    headers: { origin: "https://evil.invalid" },
  });
  assert.equal(begin.status, 403);
  const callback = async ({ path, cookie }, expected = "failed") => {
    const response = await fetch(url + path, { headers: { cookie }, redirect: "manual" });
    assert.equal(response.status, 303);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    assert.equal(response.headers.get("location"), "/?signin=" + expected);
    assert.equal(response.headers.get("referrer-policy"), "no-referrer");
  };
  for (const value of [
    "issuer",
    "audience",
    "signature",
    "tenant",
    "nonce",
    "oid",
    "expired",
    "pkce",
  ]) {
    app.dir.config.invalid = value;
    await callback(await attempt(url));
  }
  app.dir.config.invalid = "";
  const pending = await attempt(url);
  await callback({ ...pending, path: pending.path + "bad" });
  await callback(pending);
  const late = await attempt(url);
  await db.query("UPDATE login.attempts SET expires=0");
  await callback(late);
  const ok = await attempt(url);
  await callback(ok, "complete");
  const codes = app.dir.config.codes;
  await callback(ok);
  assert.equal(app.dir.config.codes, codes);
  const sam = await signIn(app);
  for (const headers of [{ origin: "https://other.invalid" }, { "x-csrf": "forged" }])
    await sam.read("/sign-out", {}, 403, headers);
  await sam.read("/pages", undefined, 401, { "x-context": "stale" });
  await db.query("UPDATE login.sessions SET expires=0");
  await sam.read("/pages", undefined, 401);
  assert.equal((await sam.read("/session")).json().session, null);
});

test("login on another process, one renewal despite cancellation, and revocation during queued work", async (t) => {
  const app = await service(t, { NOTESENSE_READERS: "1" });
  const other = await app.launch();
  const db = await sql(t, app);
  const cfg = app.dir.config;
  cfg.expires = 1;
  cfg.renewMs = 300;
  cfg.displayName = "Identifiable reviewer 321";
  const sam = await signIn(app, "Sam", other.url);
  const first = new AbortController();
  const search = fetch(app.url + "/api/v2/pages", { headers: sam.headers, signal: first.signal });
  await until(() => cfg.renewals === 1);
  const read = sam.read("/pages", undefined, 200, {}, other.url);
  first.abort();
  await assert.rejects(search, { name: "AbortError" });
  assert.deepEqual((await read).json(), { rows: [], after: null });
  assert.equal(cfg.renewals, 1);
  const keys = (await db.query("SELECT document FROM login.keys")).rows;
  assert.equal(keys.length, 1);
  assert.match(keys[0].document, /encryptedSecret/);
  const sessions = (await db.query("SELECT payload FROM login.sessions")).rows;
  assert.equal(sessions.length, 1);
  assert(!sessions[0].payload.includes(cfg.displayName));
  assert(!sessions[0].payload.includes(sam.session.csrf));
  await db.query("BEGIN; LOCK TABLE pages IN ACCESS EXCLUSIVE MODE");
  try {
    const running = sam.read("/pages", undefined, 401);
    await until(
      async () =>
        (
          await db.query(
            "SELECT count(*)::int AS n FROM pg_locks WHERE relation='pages'::regclass AND NOT granted",
          )
        ).rows[0].n > 0,
    );
    const before = cfg.lookups;
    const queued = sam.read("/pages", undefined, 401);
    await until(() => cfg.lookups > before);
    await sam.read("/sign-out", {}, 204, {}, other.url);
    await db.query("COMMIT");
    await Promise.all([running, queued]);
  } finally {
    if (db.getTransactionStatus() !== "I") await db.query("ROLLBACK");
  }
  await sam.read("/pages", undefined, 401);
});

test("complete Graph membership, strict continuation, timeout, throttling and cancellation", async (t) => {
  const app = await service(t, { NOTESENSE_GRAPH_TIMEOUT_MS: "600" });
  const other = await app.launch(),
    db = await sql(t, app);
  const { config, groups } = app.dir;
  config.pageSize = 1;
  groups.Both = [dynamics, testGroup, testGroup];
  await db.query("INSERT INTO analyses VALUES ('visible','v'),('other','w')");
  await db.query("INSERT INTO grants VALUES ('visible',$1),('visible',$2),('other',$2)", [
    dynamics,
    testGroup,
  ]);
  await db.query(`
    INSERT INTO pages VALUES ('p','visible','Report','v',1,'h'), ('q','other','Test only','v',1,'h');
    INSERT INTO reports SELECT id,'v',1,'{}','[]','[]','x','html','d','c',title,'[]' FROM pages;
  `);
  const both = await signIn(app, "Both");
  assert.deepEqual(
    (await both.read("/pages")).json().rows.map((r) => r.id),
    ["p", "q"],
  );
  assert.equal(config.lookups, 4);
  assert.equal(config.lastPageSize, 999);
  groups.Both = [];
  assert.deepEqual((await both.read("/pages")).json().rows, []);
  groups.Both = [testGroup];
  for (const fault of ["redirect", "repeat", "invalid", "incomplete", "throttle"]) {
    config.fault = fault;
    const result = await both.read("/pages", undefined, 503);
    assert.deepEqual(result.json(), { code: "unavailable" });
    if (["incomplete", "throttle"].includes(fault)) {
      const n = config.lookups;
      await both.read("/pages", undefined, 503, {}, other.url);
      assert.equal(config.lookups, n);
      await db.query("UPDATE login.throttle SET until_ms=0");
    }
  }
  config.fault = "";
  config.delayMs = 900;
  await both.read("/pages", undefined, 503);
  await until(() => config.cancelled > 0);
  config.delayMs = 0;
  config.fault = "unauthorised";
  await both.read("/pages", undefined, 401);
  assert.equal(config.renewals, 1);
});

test("application policy matrix, mixed identities and redaction on both public and private responses", async (t) => {
  const app = await service(t);
  const sam = await signIn(app);
  const path = "/api/v2/management/analyses/sensitive-identifier-382";
  const { machine } = app.dir;
  const pub = await machine(),
    admin = await machine(administrator);
  async function call(endpoint, bearer, expected, extra = {}) {
    const response = await fetch(app.url + endpoint, {
      headers: { ...(bearer && { authorization: "Bearer " + bearer }), ...extra },
    });
    const text = await response.text();
    assert.equal(response.status, expected, endpoint + " " + text + " " + app.first.logs);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
    if (expected >= 400) assert.deepEqual(Object.keys(JSON.parse(text)), ["code"]);
    return text;
  }
  for (const token of [pub, admin]) {
    await call(path + "/context", token, 200);
    await call(path + "/audit", token, 404);
    for (const endpoint of [
      "/session",
      "/pages",
      "/pages/p/layers/known",
      "/pages/p/revisions/x/resources/y",
    ])
      await call("/api/v2" + endpoint, token, 403);
    await call(path + "/context", token, 403, sam.headers);
  }
  await call(path + "/grants", pub, 403);
  await call(path + "/grants", admin, 404);
  for (const suffix of ["/report", "/revisions"]) {
    await call(path + "/pages/p" + suffix, pub, 404);
    await call(path + "/pages/p" + suffix, admin, 403);
  }
  await call(path + "/context", null, 403, sam.headers);
  await call(path + "/context", null, 401);
  for (const overrides of [
    { exp: 1 },
    { iss: "https://invalid.example" },
    { tid: dynamics },
    { aud: client },
    { oid: "invalid" },
  ])
    await call(path + "/context", await machine(publisher, overrides), 401);
  await call(path + "/context", await machine(publisher, {}, "signature"), 401);
  for (const overrides of [
    { roles: [] },
    { roles: ["other"] },
    { roles: undefined },
    { scp: "User.Read" },
    { idtyp: "user" },
    { azp: undefined },
  ])
    await call(path + "/context", await machine(publisher, overrides), 403);
  assert.equal(app.dir.config.lookups, 0);
  await call("/api/v2/pages?after=confidential-content-821", null, 409, sam.headers);
  await call("/api/v1/pages", null, 404);
  for (const value of [
    pub,
    admin,
    "integration-secret",
    staff.Sam,
    sam.session.context,
    sam.headers.cookie,
    "confidential-content-821",
    "sensitive-identifier-382",
  ])
    assert(!app.first.logs.includes(value));
});
