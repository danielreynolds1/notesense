import { createServer } from "node:http";
import { once } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { SignJWT, generateKeyPair, exportJWK } from "jose";

export const tenant = "22222222-2222-4222-8222-222222222222";
export const dynamics = "11111111-1111-4111-8111-111111111111";
export const testGroup = "33333333-3333-4333-8333-333333333333";
export const audience = "44444444-4444-4444-8444-444444444444";
export const client = "55555555-5555-4555-8555-555555555555";
export const staff = {
  Sam: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  Mei: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  Jo: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  Both: "dddddddd-dddd-4ddd-8ddd-dddddddddddd",
};
export const publisher = "Reports.Publish",
  administrator = "Grants.Manage";
const apps = {
  [publisher]: ["66666666-6666-4666-8666-666666666666", "77777777-7777-4777-8777-777777777777"],
  [administrator]: ["88888888-8888-4888-8888-888888888888", "99999999-9999-4999-8999-999999999999"],
};

export async function directory({ issuer, graph, port = 0 } = {}) {
  const keys = await generateKeyPair("RS256"),
    other = await generateKeyPair("RS256");
  const config = {
    person: "Sam",
    displayName: "",
    invalid: "",
    fault: "",
    pageSize: 999,
    delayMs: 0,
    lookups: 0,
    renewals: 0,
    expires: 3600,
    renewMs: 0,
    cancelled: 0,
    codes: 0,
    lastPageSize: 0,
  };
  const groups = { Sam: [dynamics], Mei: [testGroup], Jo: [], Both: [dynamics, testGroup] };
  const codes = new Map(),
    tokens = new Map(),
    refresh = new Map();
  const sign = (claims, invalid = "") =>
    new SignJWT(claims)
      .setIssuedAt()
      .setProtectedHeader({ alg: "RS256", kid: "test" })
      .sign(invalid === "signature" ? other.privateKey : keys.privateKey);
  const machine = async (role = publisher, overrides = {}, invalid = "") => {
    const [azp, oid] = apps[role] ?? apps[publisher];
    return sign(
      {
        iss: address,
        tid: tenant,
        aud: audience,
        exp: Math.floor(Date.now() / 1000) + 3600,
        azp,
        oid,
        sub: oid,
        idtyp: "app",
        ver: "2.0",
        roles: [role],
        ...overrides,
      },
      invalid,
    );
  };
  function issue(who, expires = config.expires) {
    const access_token = randomUUID(),
      refresh_token = randomUUID();
    tokens.set(access_token, who);
    refresh.set(refresh_token, who);
    return { access_token, refresh_token, token_type: "Bearer", expires_in: expires };
  }
  const server = createServer(async (req, res) => {
    const url = new URL(req.url, req.url.startsWith("/v1.0/") ? (graph ?? address) : address);
    if (issuer && url.pathname.startsWith(new URL(issuer).pathname + "/"))
      url.pathname = url.pathname.slice(new URL(issuer).pathname.length);
    function send(data, status = 200, headers = {}) {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(data));
    }
    const invalid = () => send({ error: "invalid_grant" }, 400);
    if (url.pathname === "/.well-known/openid-configuration")
      return send({
        issuer: address,
        authorization_endpoint: address + "/authorize",
        token_endpoint: address + "/token",
        jwks_uri: address + "/keys",
        response_types_supported: ["code"],
        subject_types_supported: ["public"],
        id_token_signing_alg_values_supported: ["RS256"],
        code_challenge_methods_supported: ["S256"],
      });
    if (url.pathname === "/keys")
      return send({
        keys: [{ ...(await exportJWK(keys.publicKey)), kid: "test", alg: "RS256", use: "sig" }],
      });
    if (url.pathname === "/authorize") {
      const params = url.searchParams;
      if (
        params.get("client_id") !== client ||
        params.get("code_challenge_method") !== "S256" ||
        !params.get("scope")?.includes("User.Read") ||
        !params.get("nonce")
      )
        return invalid();
      const code = randomUUID();
      codes.set(code, { person: config.person, params });
      const redirect = new URL(params.get("redirect_uri"));
      redirect.searchParams.set("code", code);
      redirect.searchParams.set("state", params.get("state"));
      res.writeHead(302, { location: redirect.href });
      return res.end();
    }
    if (url.pathname === "/token") {
      let body = "";
      for await (const chunk of req) body += chunk;
      const params = new URLSearchParams(body);
      if (
        params.get("client_secret") !== "integration-secret" ||
        params.get("client_id") !== client
      )
        return invalid();
      if (params.get("grant_type") === "refresh_token") {
        config.renewals++;
        const value = params.get("refresh_token"),
          person = refresh.get(value);
        refresh.delete(value);
        if (config.renewMs) await wait(config.renewMs);
        return person && config.fault !== "renew" ? send(issue(person, 3600)) : invalid();
      }
      const code = params.get("code"),
        grant = codes.get(code);
      codes.delete(code);
      config.codes++;
      if (
        !grant ||
        grant.params.get("redirect_uri") !== params.get("redirect_uri") ||
        createHash("sha256")
          .update(params.get("code_verifier") ?? "")
          .digest("base64url") !== grant.params.get("code_challenge") ||
        config.invalid === "pkce"
      )
        return invalid();
      const { person } = grant;
      const { invalid: bad } = config;
      const id_token = await sign(
        {
          tid: bad === "tenant" ? dynamics : tenant,
          oid: bad === "oid" ? "" : staff[person],
          nonce: bad === "nonce" ? "wrong" : grant.params.get("nonce"),
          name: config.displayName || person,
          _claim_names: { groups: "overage" },
          sub: person,
          iss: bad === "issuer" ? address + "/other" : address,
          exp: Math.floor(Date.now() / 1000) + (bad === "expired" ? -600 : 3600),
          aud: bad === "audience" ? audience : client,
        },
        bad,
      );
      return send({ ...issue(person), id_token });
    }
    if (url.pathname !== "/v1.0/me/transitiveMemberOf") return send({}, 404);
    config.lookups++;
    config.lastPageSize = Number(url.searchParams.get("$top"));
    const who = tokens.get(req.headers.authorization?.slice(7));
    if (!who || config.fault === "unauthorised") return send({}, 401);
    if (config.delayMs) {
      res.on("close", () => {
        if (!res.writableEnded) config.cancelled++;
      });
      await wait(config.delayMs);
    }
    const start = Number(url.searchParams.get("offset") ?? 0);
    if (config.fault === "throttle") return send({}, 429, { "retry-after": "1" });
    if (config.fault === "offline" || (config.fault === "incomplete" && start > 0))
      return send({}, 503);
    if (config.fault === "invalid") return send({ value: [{ id: "missing-type" }] });
    const all = [
      { id: dynamics, "@odata.type": "#microsoft.graph.directoryRole" },
      ...groups[who].map((id) => ({ id, "@odata.type": "#microsoft.graph.group" })),
    ];
    const next = start + config.pageSize;
    const result = { value: all.slice(start, next) };
    if (config.fault === "redirect")
      result["@odata.nextLink"] = "https://example.invalid/untrusted";
    else if (config.fault === "repeat") result["@odata.nextLink"] = url.href;
    else if (all.length > next) {
      url.searchParams.set("offset", String(next));
      result["@odata.nextLink"] = url.href;
    }
    send(result);
  });
  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  const local = "http://127.0.0.1:" + server.address().port;
  const address = issuer ?? local;
  return {
    local,
    address,
    config,
    groups,
    machine,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}

if (import.meta.main) {
  await directory({ issuer: process.env.NOTESENSE_TEST_ISSUER, port: Number(process.env.PORT) });
}
