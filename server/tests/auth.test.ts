import test from "node:test";
import { isolated } from "./isolation";
import assert from "node:assert/strict";
import { environment } from "../src/auth";
import { attemptSeconds, sessionSeconds } from "../src/sessions";
import { begin, issuer, service, login, origin } from "./connected";
import { temporary } from "./helpers";

test("require a complete HTTPS deployment configuration", () => {
  assert.equal(environment({}), undefined);
  const deployment = {
    OIDC_ISSUER: "https://issuer.test",
    OIDC_CLIENT_ID: "id",
    OIDC_CLIENT_SECRET: "secret",
    NOTESENSE_ORIGIN: origin,
  };
  assert.equal(environment(deployment)?.origin, origin);
  assert.throws(() => environment({ ...deployment, NOTESENSE_ORIGIN: "http://editor.test" }));
  assert.throws(() => environment({ ...deployment, OIDC_CLIENT_ID: "" }));
});

test("one short-lived callback bound to browser, exact state, nonce, PKCE and signed claims", async (t) => {
  const root = temporary(t);
  const idp = await issuer();
  let now = Date.now();
  const app = service(root, idp, () => now);
  try {
    const attempt = await begin(app);
    const fail = "/?signin=failed";
    assert.equal((await app.inject(attempt.url)).headers.location, fail);
    assert.equal((await app.inject(attempt)).headers.location, "/?signin=complete");
    assert.equal((await app.inject(attempt)).headers.location, fail);
    const stale = await begin(app);
    now += attemptSeconds * 1000;
    assert.equal((await app.inject(stale)).headers.location, fail);
    const wrong = await begin(app);
    assert.equal(
      (await app.inject({ ...wrong, url: wrong.url + "&state=other" })).headers.location,
      fail,
    );
    for (const bad of ["nonce", "issuer", "audience", "expired", "signature"]) {
      idp.config.invalid = bad;
      assert.equal((await app.inject(await begin(app))).headers.location, fail, bad);
    }
  } finally {
    await app.close();
    await idp.close();
  }
});
test("rotate a persistent account session and reject stale tabs, forged requests and expiry", async (t) => {
  const root = temporary(t);
  const idp = await issuer();
  let now = Date.now();
  let app = service(root, idp, () => now);
  try {
    const a = await login(app);
    await app.close();
    app = service(root, idp, () => now);
    const session = async (cookies: Record<string, string>) =>
      (await app.inject({ url: "/api/v1/session", cookies })).json().account;
    assert.deepEqual(await session(a.cookies), a.account);
    const next = await login(app, a.cookies);
    assert.equal(await session(a.cookies), null);
    assert.equal(next.account.owner, a.account.owner);
    assert.notEqual(next.account.context, a.account.context);
    idp.config.subject = "Bob";
    const b = await login(app, next.cookies);
    assert.notEqual(b.account.owner, next.account.owner);
    assert.equal(await session(next.cookies), null);
    const revoke = (headers: Record<string, string>) =>
      app.inject({ method: "POST", url: "/api/v1/sign-out", cookies: b.cookies, headers });
    assert.equal((await revoke(a.headers)).statusCode, 401);
    assert.equal((await revoke({ ...b.headers, origin: "https://foreign.test" })).statusCode, 403);
    assert.equal((await revoke({ ...b.headers, "x-csrf": "wrong" })).statusCode, 403);
    assert.deepEqual(await session(b.cookies), b.account);
    assert.equal((await revoke(b.headers)).statusCode, 204);
    assert.equal(await session(b.cookies), null);
    const c = await login(app);
    now += sessionSeconds * 1000;
    assert.equal(await session(c.cookies), null);
  } finally {
    await app.close();
    await idp.close();
  }
});

test("one guard protects private routes before parsing request data", async (t) => {
  const idp = await issuer();
  const app = service(temporary(t), idp);
  try {
    const a = await login(app);
    idp.config.subject = "Bob";
    const b = await login(app);
    await isolated(app, a, b, { method: "POST", url: "/api/v1/sign-out" });
  } finally {
    await app.close();
    await idp.close();
  }
});
