import { randomBytes } from "node:crypto";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import cookies from "@fastify/cookie";
import * as oidc from "openid-client";
import {
  api,
  errors,
  RepositoryError,
  type Session,
  type Access,
} from "../../../web/src/repository/protocol";
import { check } from "./contract";
import { digest } from "./store";
import { objectId, resolveGroups, type GraphAccess, type ProviderDirectory } from "./directory";
import type { Viewer } from "./access";

export type Provider = {
  origin: string;
  tenant: string;
  directory: ProviderDirectory;
  connect: () => Promise<oidc.Configuration>;
};
export function entra(env: NodeJS.ProcessEnv): Provider {
  const { NOTESENSE_ORIGIN: origin, OIDC_CLIENT_ID: client, OIDC_CLIENT_SECRET: secret } = env;
  const tenant = objectId(env.NOTESENSE_TENANT);
  check(
    origin &&
      new URL(origin).origin === origin &&
      origin.startsWith("https://") &&
      client &&
      secret,
  );
  const issuer = new URL("https://login.microsoftonline.com/" + tenant + "/v2.0");
  return {
    origin,
    tenant,
    directory: { endpoint: "https://graph.microsoft.com/v1.0/me/transitiveMemberOf" },
    connect: () => oidc.discovery(issuer, client, {}, oidc.ClientSecretPost(secret)),
  };
}
type Attempt = { state: string; nonce: string; verifier: string; expires: number };
type Login = { session: Session; expires: number; access: GraphAccess; revoked: Int32Array };
const key = "__Host-notesense-repository",
  pendingKey = key + "-login";
const cookie = { secure: true, httpOnly: true, path: "/", sameSite: "lax" } as const;
const opaque = () => randomBytes(32).toString("base64url");

declare module "fastify" {
  interface FastifyRequest {
    viewer: Viewer;
    directoryMs: number;
  }
}

export function identity(app: FastifyInstance, provider: Provider, epoch: string) {
  const cursorKey = opaque();
  const attempts = new Map<string, Attempt>(),
    logins = new Map<string, Login>();
  const forget = (token: string) => {
    const old = logins.get(token);
    if (old) Atomics.store(old.revoked, 0, 1);
    logins.delete(token);
  };
  const cleanup = () => {
    const now = Date.now();
    for (const [id, attempt] of attempts) if (attempt.expires <= now) attempts.delete(id);
    for (const [id, l] of logins) if (l.expires <= now) forget(id);
  };
  const timer = setInterval(cleanup, 60_000).unref();
  app.addHook("onClose", async () => {
    clearInterval(timer);
    for (const id of logins.keys()) forget(id);
    attempts.clear();
  });
  let config: Promise<oidc.Configuration> | undefined;
  const connect = () =>
    (config ??= provider
      .connect()
      .then((c) => {
        oidc.enableNonRepudiationChecks(c);
        return c;
      })
      .catch(() => {
        config = undefined;
        throw new RepositoryError("unavailable");
      }));
  const lookup = (req: FastifyRequest) => {
    const token = digest(req.cookies[key] ?? "");
    const login = logins.get(token);
    if (login && login.expires <= Date.now()) {
      forget(token);
      return;
    }
    return login;
  };
  const sameOrigin = (req: FastifyRequest) =>
    check(req.headers.origin === provider.origin, "forbidden");
  function current(req: FastifyRequest) {
    const login = lookup(req);
    check(login && req.headers["x-context"] === login.session.context, "sign_in");
    if (req.method !== "GET" && req.method !== "HEAD") {
      sameOrigin(req);
      check(req.headers["x-csrf"] === login.session.csrf, "forbidden");
    }
    return login;
  }
  app.register(cookies);
  app.addHook("onRequest", async (req, reply) => {
    reply.header("X-Content-Type-Options", "nosniff").header("Referrer-Policy", "no-referrer");
    if (req.url.startsWith("/api/")) reply.header("Cache-Control", "private, no-store");
  });
  app.setErrorHandler((error, _req, reply) => {
    const code =
      error instanceof RepositoryError
        ? error.code
        : error instanceof Error && "statusCode" in error && Number(error.statusCode) < 500
          ? "invalid"
          : "unavailable";
    return reply.code(errors[code]).send({ code });
  });
  app.setNotFoundHandler((_req, reply) => reply.code(404).send({ code: "missing" }));
  app.get(api + "/session", async (req): Promise<Access> => ({
    enabled: true,
    session: lookup(req)?.session ?? null,
  }));
  app.post(api + "/sign-in", async (req, reply) => {
    sameOrigin(req);
    cleanup();
    check(attempts.size < 1024 && logins.size < 10000, "busy");
    const c = await connect(),
      token = opaque();
    const attempt = {
      state: oidc.randomState(),
      nonce: oidc.randomNonce(),
      verifier: oidc.randomPKCECodeVerifier(),
      expires: Date.now() + 300_000,
    };
    const location = oidc.buildAuthorizationUrl(c, {
      redirect_uri: provider.origin + api + "/callback",
      scope: "openid profile offline_access https://graph.microsoft.com/User.Read",
      response_type: "code",
      state: attempt.state,
      nonce: attempt.nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(attempt.verifier),
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    attempts.set(digest(token), attempt);
    reply.setCookie(pendingKey, token, { ...cookie, maxAge: 300 });
    return { location: location.href };
  });
  app.get(api + "/callback", async (req, reply) => {
    const pending = digest(req.cookies[pendingKey] ?? "");
    const attempt = attempts.get(pending);
    attempts.delete(pending);
    reply.clearCookie(pendingKey, cookie);
    try {
      check(attempt && attempt.expires > Date.now(), "sign_in");
      const c = await connect();
      const tokens = await oidc.authorizationCodeGrant(c, new URL(req.url, provider.origin), {
        pkceCodeVerifier: attempt.verifier,
        expectedNonce: attempt.nonce,
        expectedState: attempt.state,
        idTokenExpected: true,
      });
      const claims = tokens.claims();
      check(
        claims?.sub &&
          claims.iss === c.serverMetadata().issuer &&
          objectId(claims.tid) === provider.tenant &&
          claims.exp * 1000 > Date.now(),
        "sign_in",
      );
      const id = objectId(claims.oid);
      const name =
        typeof claims.name === "string" && claims.name.trim()
          ? claims.name.trim().slice(0, 100)
          : "Engineer " + id.slice(0, 8);
      const session = { author: { id, name }, context: opaque(), csrf: opaque(), epoch };
      const secret = opaque();
      forget(digest(req.cookies[key] ?? ""));
      logins.set(digest(secret), {
        session,
        expires: Date.now() + 8 * 3600_000,
        revoked: new Int32Array(new SharedArrayBuffer(4)),
        access: {
          accessToken: tokens.access_token,
          expiresAt: Date.now() + (tokens.expires_in ?? 3600) * 1000,
          ...(tokens.refresh_token && { refresh: tokens.refresh_token }),
        },
      });
      reply.setCookie(key, secret, { ...cookie, maxAge: 8 * 3600 });
      return reply.redirect("/?signin=complete", 303);
    } catch {
      return reply.redirect("/?signin=failed", 303);
    }
  });
  app.post(api + "/sign-out", async (req, reply) => {
    current(req);
    forget(digest(req.cookies[key]!));
    return reply.clearCookie(key, cookie).code(204).send();
  });
  return async function guard(req: FastifyRequest, reply: FastifyReply) {
    const login = current(req),
      { access, session } = login;
    const start = performance.now();
    const renew = async () => {
      check(access.refresh, "sign_in");
      try {
        const refreshed = await oidc.refreshTokenGrant(await connect(), access.refresh);
        const claims = refreshed.claims();
        if (claims)
          check(
            objectId(claims.tid) === provider.tenant && objectId(claims.oid) === session.author.id,
            "sign_in",
          );
        access.accessToken = refreshed.access_token;
        access.expiresAt = Date.now() + (refreshed.expires_in ?? 3600) * 1000;
        if (refreshed.refresh_token) access.refresh = refreshed.refresh_token;
      } catch {
        throw new RepositoryError("sign_in");
      }
    };
    // Disconnecting a superseded search must stop its membership pagination.
    // Token renewal is shared across the session and outlives any one request.
    const request = new AbortController();
    const abort = () => request.abort();
    if (reply.raw.destroyed) abort();
    reply.raw.once("close", abort);
    let groups;
    try {
      groups = await resolveGroups(provider.directory, access, renew, request.signal);
    } finally {
      reply.raw.off("close", abort);
    }
    req.directoryMs = performance.now() - start;
    check(current(req) === login, "sign_in");
    req.viewer = {
      author: session.author,
      tenant: provider.tenant,
      context: session.context,
      cursorKey,
      groups,
      validUntil: Math.min(Date.now() + 15_000, login.expires, access.expiresAt),
      revoked: login.revoked,
    };
  };
}
