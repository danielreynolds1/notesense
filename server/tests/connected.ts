import Fastify, { type FastifyInstance } from "fastify";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as oidc from "openid-client";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import type { Account } from "../../web/src/sync/protocol";
import { createServer } from "../src/app";

// A loopback-only issuer. No bypass is built into the production API.
export async function issuer() {
  const provider = Fastify();
  const keys = await generateKeyPair("RS256");
  const other = await generateKeyPair("RS256");
  const config = { subject: "Alice", invalid: "" };
  const grants = new Map<string, URLSearchParams>();
  provider.get("/.well-known/openid-configuration", async () => ({
    issuer: address,
    authorization_endpoint: address + "/authorize",
    token_endpoint: address + "/token",
    jwks_uri: address + "/keys",
    response_types_supported: ["code"],
    subject_types_supported: ["public"],
    id_token_signing_alg_values_supported: ["RS256"],
    code_challenge_methods_supported: ["S256"],
  }));
  provider.get("/keys", async () => ({
    keys: [{ ...(await exportJWK(keys.publicKey)), kid: "test", alg: "RS256", use: "sig" }],
  }));
  provider.get("/authorize", async (req, reply) => {
    const params = new URL(req.url, address).searchParams;
    assert.equal(params.get("client_id"), "test");
    assert.equal(params.get("code_challenge_method"), "S256");
    const code = randomUUID();
    grants.set(code, params);
    const callback = new URL(params.get("redirect_uri")!);
    assert.equal(callback.pathname, "/api/v1/callback");
    callback.searchParams.set("code", code);
    callback.searchParams.set("state", params.get("state")!);
    return reply.redirect(callback.href);
  });
  provider.addContentTypeParser(
    "application/x-www-form-urlencoded",
    { parseAs: "string" },
    (_req, body, done) => done(null, new URLSearchParams(String(body))),
  );
  provider.post("/token", async (req) => {
    const fields = req.body as URLSearchParams;
    const code = fields.get("code")!;
    const attempt = grants.get(code)!;
    grants.delete(code);
    assert.equal(
      req.headers.authorization,
      "Basic " + Buffer.from("test:secret").toString("base64"),
    );
    assert.equal(fields.get("redirect_uri"), attempt.get("redirect_uri"));
    assert.equal(
      await oidc.calculatePKCECodeChallenge(fields.get("code_verifier")!),
      attempt.get("code_challenge"),
    );
    const { subject, invalid } = config;
    const token = await new SignJWT({
      nonce: invalid === "nonce" ? "wrong" : attempt.get("nonce"),
      name: subject,
      email: "same@example.test",
    })
      .setIssuedAt()
      .setExpirationTime(invalid === "expired" ? "-10m" : "10m")
      .setSubject(subject)
      .setIssuer(invalid === "issuer" ? address + "/wrong" : address)
      .setAudience(invalid === "audience" ? "other" : "test")
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .sign(invalid === "signature" ? other.privateKey : keys.privateKey);
    return { access_token: randomUUID(), token_type: "Bearer", id_token: token };
  });
  const address = await provider.listen({ host: "127.0.0.1", port: 0 });
  const connect = () =>
    oidc.discovery(new URL(address), "test", {}, oidc.ClientSecretBasic("secret"), {
      execute: [oidc.allowInsecureRequests],
    });
  return { config, connect, close: () => provider.close() };
}

export const origin = "https://notesense.test";
export function service(
  data: string,
  idp: Awaited<ReturnType<typeof issuer>>,
  now = Date.now,
  readOnly = false,
) {
  return createServer({
    data,
    readOnly,
    webRoot: resolve("../web/dist"),
    provider: { origin, connect: idp.connect },
    now,
  });
}

export async function begin(app: FastifyInstance) {
  const start = await app.inject({ url: "/api/v1/sign-in", method: "POST", headers: { origin } });
  assert.equal(start.statusCode, 200, start.body);
  const attempt = start.cookies[0]!;
  const auth = await fetch(start.json().location, { redirect: "manual" });
  assert.equal(auth.status, 302);
  const url = new URL(auth.headers.get("location")!);
  return { url: url.pathname + url.search, cookies: { [attempt.name]: attempt.value } };
}

export async function login(app: FastifyInstance, old: Record<string, string> = {}) {
  const attempt = await begin(app);
  const response = await app.inject({ ...attempt, cookies: { ...old, ...attempt.cookies } });
  assert.equal(response.headers.location, "/?signin=complete");
  const key = response.cookies.find((c) => c.name === "__Host-notesense")!;
  assert(key.secure && key.httpOnly && key.sameSite === "Lax" && key.path === "/" && !key.domain);
  const cookies = { [key.name]: key.value };
  const state = await app.inject({ url: "/api/v1/session", cookies });
  assert.equal(state.headers["cache-control"], "private, no-store");
  const account = state.json().account as Account;
  const headers = {
    origin,
    "x-owner": account.owner,
    "x-csrf": account.csrf,
    "x-context": account.context,
  };
  return { cookies, account, headers };
}

// Reused by the production-build editor checks and benchmark.
export async function connected(
  data: string,
  now = Date.now,
  webRoot = fileURLToPath(new URL("../../../web/dist", import.meta.url)),
) {
  const idp = await issuer();
  const provider = { origin: "", connect: idp.connect };
  let app = createServer({ webRoot, data, provider, now });
  try {
    provider.origin = await app.listen({ host: "127.0.0.1", port: 0 });
  } catch (error) {
    await app.close();
    await idp.close();
    throw error;
  }
  return {
    url: provider.origin,
    config: idp.config,
    async restart(directory = data, readOnly = false) {
      await app.close();
      app = createServer({ webRoot, data: directory, provider, now, readOnly });
      await app.listen({ host: "127.0.0.1", port: Number(new URL(provider.origin).port) });
    },
    close: async () => {
      await app.close();
      await idp.close();
    },
  };
}
