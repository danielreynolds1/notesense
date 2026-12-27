import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import Fastify from "fastify";
import { identity } from "../src/repo/identity";
import { api } from "../../web/src/repository/protocol";
import { authorise, directory, login, staff, dynamics, testGroup } from "./directory";

async function fixture(t: TestContext) {
  const dir = await directory();
  t.after(() => dir.close());
  const app = Fastify({ logger: false });
  t.after(() => app.close());
  const guard = identity(app, dir.provider, "storage");
  app.post("/checked", { onRequest: guard }, async (req) => ({
    id: req.viewer.author.id,
    groups: req.viewer.groups,
  }));
  const read = (who: Awaited<ReturnType<typeof login>>, override: Record<string, string> = {}) =>
    app.inject({
      method: "POST",
      url: "/checked",
      cookies: who.cookies,
      headers: { ...who.headers, ...override },
    });
  return { app, dir, read };
}
test("the issuer, audience, nonce, tenant, object ID, signature and expiration bind sign-in", async (t) => {
  const { app, dir } = await fixture(t);
  for (const invalid of ["issuer", "audience", "tenant", "oid", "nonce", "expired", "signature"]) {
    dir.config.invalid = invalid;
    const attempt = await authorise(app);
    const response = await app.inject(attempt);
    assert.equal(response.headers.location, "/?signin=failed", invalid);
  }
});
test("rotating context, same names and sign-out do not confuse identities", async (t) => {
  const { app, dir, read } = await fixture(t);
  dir.config.displayName = "Same";
  const sam = await login(app);
  assert.equal((await read(sam, { origin: "https://example.invalid" })).statusCode, 403);
  assert.equal((await read(sam, { "x-csrf": "wrong" })).statusCode, 403);
  dir.config.person = "Mei";
  const mei = await login(app, sam.cookies);
  assert.equal((await read(sam)).statusCode, 401);
  assert.equal(sam.session.author.name, mei.session.author.name);
  assert.notEqual(sam.session.author.id, mei.session.author.id);
  assert.equal((await read(mei, sam.headers)).statusCode, 401);
  assert.equal((await read(mei)).json().id, staff.Mei);
  const out = await app.inject({
    method: "POST",
    url: api + "/sign-out",
    headers: mei.headers,
    cookies: mei.cookies,
  });
  assert.equal(out.statusCode, 204);
  assert.equal((await read(mei)).statusCode, 401);
});
test("resolve transitive groups including a final page on every request, ignoring role and client claims", async (t) => {
  const { app, dir, read } = await fixture(t);
  dir.config.person = "Both";
  dir.config.pageSize = 1;
  const both = await login(app);
  assert.deepEqual((await read(both)).json().groups, [dynamics, testGroup]);
  assert.equal(dir.config.lookups, 3);
  dir.groups.Both = [testGroup];
  assert.deepEqual((await read(both, { "x-groups": dynamics })).json().groups, [testGroup]);
  dir.groups.Both = [];
  assert.deepEqual((await read(both)).json().groups, []);
});
test("an incomplete, malformed or timed out directory fails closed and throttling respects retry-after", async (t) => {
  const { app, dir, read } = await fixture(t);
  dir.config.pageSize = 1;
  for (const fault of ["incomplete", "invalid", "redirect", "offline", "throttle"]) {
    const sam = await login(app);
    dir.config.fault = fault;
    const res = await read(sam);
    assert.equal(res.statusCode, 503, fault);
    assert.deepEqual(res.json(), { code: "unavailable" });
    if (fault === "throttle") {
      const count = dir.config.lookups;
      assert.equal((await read(sam)).statusCode, 503);
      assert.equal(dir.config.lookups, count);
    }
  }
  dir.config.fault = "";
  dir.provider.directory.timeoutMs = 10;
  dir.config.delayMs = 60;
  assert.equal((await read(await login(app))).statusCode, 503);
});
test("renew an expiring delegated token once, without exporting it to the editor", async (t) => {
  const { app, dir, read } = await fixture(t);
  dir.config.expires = 1;
  const sam = await login(app);
  dir.config.expires = 3600;
  const result = await Promise.all([read(sam), read(sam)]);
  assert(result.every((r) => r.statusCode === 200));
  assert.equal(dir.config.renewals, 1);
  assert.deepEqual(Object.keys(sam.session).sort(), ["author", "context", "csrf", "epoch"]);
  dir.config.expires = 1;
  const short = await login(app);
  dir.config.fault = "renew";
  assert.equal((await read(short)).statusCode, 401);
});

test("disconnecting an obsolete request ends its Graph lookup without cancelling a newer lookup", async (t) => {
  const { app, dir, read } = await fixture(t);
  const sam = await login(app);
  const membership = Fastify({ logger: false });
  const arrived = Promise.withResolvers<void>(),
    release = Promise.withResolvers<void>(),
    closed = Promise.withResolvers<boolean>();
  let requests = 0;
  membership.get("/groups", async (_req, reply) => {
    if (++requests === 1) {
      reply.raw.once("close", () => closed.resolve(!reply.raw.writableEnded));
      arrived.resolve();
      await release.promise;
    }
    return { value: [{ "@odata.type": "#microsoft.graph.group", id: dynamics }] };
  });
  t.after(() => membership.close());
  dir.provider.directory.endpoint =
    (await membership.listen({ host: "127.0.0.1", port: 0 })) + "/groups";
  const address = await app.listen({ host: "127.0.0.1", port: 0 });
  const controller = new AbortController();
  const cookie = Object.entries(sam.cookies)
    .map(([name, value]) => name + "=" + value)
    .join("; ");
  try {
    const pending = fetch(address + "/checked", {
      method: "POST",
      headers: { ...sam.headers, cookie },
      signal: controller.signal,
    });
    await Promise.race([
      arrived.promise,
      pending.then((r) => assert.fail("Unexpected status " + r.status)),
    ]);
    controller.abort();
    await assert.rejects(pending, { name: "AbortError" });
    const next = await read(sam);
    assert.equal(next.statusCode, 200);
    assert.deepEqual(next.json().groups, [dynamics]);
    assert.equal(requests, 2);
    const timeout = setTimeout(() => closed.resolve(false), 1000);
    try {
      assert.equal(
        await closed.promise,
        true,
        "Old lookup still running after its client disconnected",
      );
    } finally {
      clearTimeout(timeout);
    }
  } finally {
    controller.abort();
    release.resolve();
  }
});
