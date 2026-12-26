import Fastify, { type FastifyInstance } from "fastify";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import * as oidc from "openid-client";
import { SignJWT, generateKeyPair, exportJWK } from "jose";
import { api, type Session } from "../../web/src/repository/protocol";
import type { Provider } from "../src/repo/identity";
export const tenant = "22222222-2222-4222-8222-222222222222";
export const dynamics = "11111111-1111-4111-8111-111111111111",
  testGroup = "33333333-3333-4333-8333-333333333333";
export const origin = "https://notesense.test";
export const staff: Record<string, string> = {
  Sam: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  Mei: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  Jo: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  Both: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
};
// The loopback issuer issues delegated access tokens and serves a separate
// paginated membership endpoint. Production has no bypass or group fixture.
export async function directory() {
  const app = Fastify({ logger: false });
  const keys = await generateKeyPair("RS256"),
    other = await generateKeyPair("RS256");
  const config = {
    person: "Sam",
    displayName: "",
    invalid: "",
    fault: "",
    pageSize: 100,
    delayMs: 0,
    lookups: 0,
    renewals: 0,
    expires: 3600,
  };
  const groups: Record<string, string[]> = {
    Sam: [dynamics],
    Mei: [testGroup],
    Jo: [],
    Both: [dynamics, testGroup],
  };
  const codes = new Map<string, { params: URLSearchParams; person: string }>();
  const tokens = new Map<string, string>(),
    refreshes = new Map<string, string>();
  app.get("/.well-known/openid-configuration", async () => ({
    issuer: address,
    authorization_endpoint: address + "/authorize",
    token_endpoint: address + "/token",
    jwks_uri: address + "/keys",
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    code_challenge_methods_supported: ["S256"],
  }));
  app.get("/keys", async () => ({
    keys: [{ ...(await exportJWK(keys.publicKey)), kid: "test", alg: "RS256", use: "sig" }],
  }));
  app.get("/authorize", async (req, reply) => {
    const params = new URL(req.url, address).searchParams;
    assert.equal(params.get("client_id"), "test");
    assert.equal(params.get("code_challenge_method"), "S256");
    assert.match(params.get("scope")!, /User\.Read/);
    const code = randomUUID();
    codes.set(code, { params, person: config.person });
    const url = new URL(params.get("redirect_uri")!);
    assert.equal(url.pathname, api + "/callback");
    url.searchParams.set("code", code);
    url.searchParams.set("state", params.get("state")!);
    return reply.redirect(url.href);
  });
  app.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string" },
    (_req, body, done) => done(null, new URLSearchParams(String(body))),
  );
  function issue(person: string) {
    const bearer = randomUUID(),
      renew = randomUUID();
    tokens.set(bearer, person);
    refreshes.set(renew, person);
    return {
      access_token: bearer,
      refresh_token: renew,
      token_type: "Bearer",
      expires_in: config.expires,
    };
  }
  app.post("/token", async (req, reply) => {
    const fields = req.body as URLSearchParams;
    assert.equal(fields.get("client_secret"), "secret");
    if (fields.get("grant_type") === "refresh_token") {
      config.renewals++;
      const value = fields.get("refresh_token")!,
        who = refreshes.get(value);
      refreshes.delete(value);
      if (!who || config.fault === "renew") return reply.code(400).send({ error: "invalid_grant" });
      return issue(who);
    }
    const code = fields.get("code")!,
      { params, person } = codes.get(code)!;
    codes.delete(code);
    assert.equal(fields.get("redirect_uri"), params.get("redirect_uri"));
    assert.equal(
      await oidc.calculatePKCECodeChallenge(fields.get("code_verifier")!),
      params.get("code_challenge"),
    );
    const { invalid } = config;
    const idToken = await new SignJWT({
      tid: invalid === "tenant" ? dynamics : tenant,
      oid: invalid === "oid" ? "" : staff[person],
      nonce: invalid === "nonce" ? "bad" : params.get("nonce"),
      name: config.displayName || person,
      _claim_names: { groups: "overage" },
    })
      .setIssuedAt()
      .setSubject(person)
      .setIssuer(invalid === "issuer" ? address + "/other" : address)
      .setExpirationTime(invalid === "expired" ? "-10m" : "1h")
      .setAudience(invalid === "audience" ? "other" : "test")
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .sign(invalid === "signature" ? other.privateKey : keys.privateKey);
    return { ...issue(person), id_token: idToken };
  });
  app.get("/v1.0/me/transitiveMemberOf", async (req, reply) => {
    config.lookups++;
    const who = tokens.get(req.headers.authorization?.slice(7) ?? "");
    if (!who || config.fault === "unauthorised") return reply.code(401).send({});
    if (config.delayMs) await wait(config.delayMs);
    const url = new URL(req.url, address);
    const start = Number(url.searchParams.get("offset") ?? 0);
    if (config.fault === "throttle") return reply.header("Retry-After", "3").code(429).send({});
    if (config.fault === "offline" || (config.fault === "incomplete" && start > 0))
      return reply.code(503).send({});
    if (config.fault === "invalid") return { value: [{ id: "no-type" }] };
    const all = [
      { id: dynamics, "@odata.type": "#microsoft.graph.directoryRole" },
      ...(groups[who] ?? []).map((id) => ({ id, "@odata.type": "#microsoft.graph.group" })),
    ];
    const next = start + config.pageSize;
    const result: Record<string, unknown> = { value: all.slice(start, next) };
    if (config.fault === "redirect")
      result["@odata.nextLink"] = "https://example.invalid/untrusted";
    else if (all.length > next) {
      url.searchParams.set("offset", String(next));
      result["@odata.nextLink"] = url.href;
    }
    return result;
  });
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  const provider: Provider = {
    tenant,
    origin,
    directory: { endpoint: address + "/v1.0/me/transitiveMemberOf" },
    connect: () =>
      oidc.discovery(new URL(address), "test", {}, oidc.ClientSecretPost("secret"), {
        execute: [oidc.allowInsecureRequests],
      }),
  };
  return { groups, config, provider, close: () => app.close() };
}
export type Directory = Awaited<ReturnType<typeof directory>>;
export async function authorise(app: FastifyInstance) {
  const initial = await app.inject({ method: "POST", url: api + "/sign-in", headers: { origin } });
  assert.equal(initial.statusCode, 200, initial.body);
  const attempt = initial.cookies[0]!;
  const redirect = await fetch(initial.json().location, { redirect: "manual" });
  const url = new URL(redirect.headers.get("location")!);
  return { url: url.pathname + url.search, cookies: { [attempt.name]: attempt.value } };
}
export async function login(app: FastifyInstance, old: Record<string, string> = {}) {
  const attempt = await authorise(app);
  const response = await app.inject({ ...attempt, cookies: { ...old, ...attempt.cookies } });
  assert.equal(response.headers.location, "/?signin=complete");
  const cookie = response.cookies.find((x) => x.name === "__Host-notesense-repository")!;
  assert(cookie.httpOnly && cookie.secure && cookie.sameSite === "Lax");
  const cookies = { [cookie.name]: cookie.value };
  const state = await app.inject({ url: api + "/session", cookies });
  assert.equal(state.headers["cache-control"], "private, no-store");
  const session = state.json().session as Session;
  const headers = { origin, "x-context": session.context, "x-csrf": session.csrf };
  return { cookies, headers, session };
}
