import { createHash, randomBytes } from "node:crypto";
import cookies from "@fastify/cookie";
import type { FastifyInstance, FastifyRequest } from "fastify";
import * as oidc from "openid-client";
import {
  api,
  ServiceError,
  statuses,
  type Account,
  type SessionInfo,
} from "../../web/src/sync/protocol";
import type { Pool } from "./pool";
import { ensure } from "./contract";
import { attemptSeconds, sessionSeconds } from "./sessions";

declare module "fastify" {
  interface FastifyRequest {
    account: Account;
    accountStart: number;
  }
}

export type Provider = { origin: string; connect: () => Promise<oidc.Configuration> };
export function environment(env: NodeJS.ProcessEnv): Provider | undefined {
  const {
    NOTESENSE_ORIGIN: origin,
    OIDC_ISSUER: issuer,
    OIDC_CLIENT_ID: id,
    OIDC_CLIENT_SECRET: secret,
  } = env;
  if (!origin && !issuer && !id && !secret) return;
  if (
    !origin ||
    !issuer ||
    !id ||
    !secret ||
    new URL(origin).origin !== origin ||
    new URL(origin).protocol !== "https:" ||
    new URL(issuer).protocol !== "https:"
  )
    throw new Error("Configure an HTTPS origin, HTTPS issuer, client ID and secret together");
  return {
    origin,
    connect: () => oidc.discovery(new URL(issuer), id, {}, oidc.ClientSecretBasic(secret)),
  };
}

const opaque = () => randomBytes(32).toString("base64url");
const digest = (value: string | undefined) =>
  createHash("sha256")
    .update(value ?? "")
    .digest("hex");
const sessionKey = "__Host-notesense";
const attemptKey = "__Host-notesense-login";
const cookie = { secure: true, httpOnly: true, sameSite: "lax", path: "/" } as const;

export function authentication(
  app: FastifyInstance,
  pool: Pool,
  provider: Provider | undefined,
  now: () => number,
) {
  app.register(cookies);
  app.addHook("onRequest", async (req, reply) => {
    reply.header("X-Content-Type-Options", "nosniff").header("Referrer-Policy", "no-referrer");
    if (req.url.startsWith("/api/")) reply.header("Cache-Control", "private, no-store");
  });
  app.setErrorHandler((error, _req, reply) => {
    const status = error instanceof Error && "statusCode" in error ? Number(error.statusCode) : 500;
    const code =
      error instanceof ServiceError
        ? error.code
        : status === 413
          ? "quota"
          : status < 500
            ? "invalid"
            : "unavailable";
    return reply.code(statuses[code]).send({ code });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ code: "missing" }));

  let pending: Promise<oidc.Configuration> | undefined;
  async function configuration() {
    ensure(provider, "unavailable");
    pending ??= provider
      .connect()
      .then((config) => {
        oidc.enableNonRepudiationChecks(config);
        return config;
      })
      .catch(() => {
        pending = undefined;
        throw new ServiceError("unavailable");
      });
    return pending;
  }
  const session = async (req: FastifyRequest) =>
    provider && req.cookies[sessionKey]
      ? ((await pool.control("session", digest(req.cookies[sessionKey]), now())) ?? null)
      : null;
  const checkOrigin = (req: FastifyRequest) =>
    ensure(provider && req.headers.origin === provider.origin, "forbidden");
  app.get(api + "/session", async (req): Promise<SessionInfo> => ({
    signIn: !!provider,
    account: await session(req),
  }));
  app.post(api + "/sign-in", async (req, reply) => {
    checkOrigin(req);
    ensure(provider, "unavailable");
    const config = await configuration();
    const attempt = {
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
      verifier: oidc.randomPKCECodeVerifier(),
      callback: provider.origin + api + "/callback",
    };
    const authorization = oidc.buildAuthorizationUrl(config, {
      redirect_uri: attempt.callback,
      scope: "openid profile",
      response_type: "code",
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(attempt.verifier),
      code_challenge_method: "S256",
    });
    const key = opaque();
    await pool.control("remember", digest(key), attempt, now());
    reply.setCookie(attemptKey, key, { ...cookie, maxAge: attemptSeconds });
    return { location: authorization.href };
  });
  app.get(api + "/callback", async (req, reply) => {
    reply.clearCookie(attemptKey, cookie);
    try {
      ensure(provider && req.cookies[attemptKey], "sign_in");
      const attempt = await pool.control("consume", digest(req.cookies[attemptKey]), now());
      ensure(attempt && attempt.callback === provider.origin + api + "/callback", "sign_in");
      const url = new URL(req.url, provider.origin);
      ensure(url.origin + url.pathname === attempt.callback, "sign_in");
      const config = await configuration();
      const grant = await oidc.authorizationCodeGrant(config, url, {
        pkceCodeVerifier: attempt.verifier,
        expectedNonce: attempt.nonce,
        expectedState: attempt.state,
        idTokenExpected: true,
      });
      const claims = grant.claims();
      ensure(claims && claims.sub && claims.iss === config.serverMetadata().issuer, "sign_in");
      const library = await pool.control("provision", claims.iss, claims.sub);
      const label = [claims.name, claims.preferred_username]
        .find((s): s is string => typeof s === "string" && !!s.trim())
        ?.trim()
        .slice(0, 100);
      const key = opaque();
      const account = {
        ...library,
        label: (label ? label + " · " : "Account ") + library.owner.slice(0, 8),
        context: opaque(),
        csrf: opaque(),
      };
      await pool.control("rotate", digest(req.cookies[sessionKey]), digest(key), account, now());
      reply.setCookie(sessionKey, key, { ...cookie, maxAge: sessionSeconds });
      return reply.redirect("/?signin=complete", 303);
    } catch {
      return reply.redirect("/?signin=failed", 303);
    }
  });

  async function authorise(req: FastifyRequest) {
    const account = await session(req);
    ensure(account, "sign_in");
    ensure(
      req.headers["x-owner"] === account.owner && req.headers["x-context"] === account.context,
      "sign_in",
    );
    if (req.method !== "GET" && req.method !== "HEAD") {
      checkOrigin(req);
      ensure(req.headers["x-csrf"] === account.csrf, "forbidden");
    }
    return account;
  }

  return async function requireAccount(req: FastifyRequest) {
    req.accountStart = performance.now();
    req.account = await authorise(req);
  };
}

export function accountRoutes(scoped: FastifyInstance, pool: Pool) {
  scoped.post(api + "/sign-out", async (req, reply) => {
    await pool.control("revoke", digest(req.cookies[sessionKey]), req.account.context);
    return reply.clearCookie(sessionKey, cookie).code(204).send();
  });
}
