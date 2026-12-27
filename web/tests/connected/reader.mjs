import assert from "node:assert/strict";

export async function attempt(url, origin = url, authorize = (url) => url) {
  const first = await fetch(url + "/api/v2/sign-in", { method: "POST", headers: { origin } });
  assert.equal(first.status, 200);
  const cookie = first.headers.get("set-cookie").split(";")[0];
  const redirect = await fetch(authorize((await first.json()).location), { redirect: "manual" });
  const callback = new URL(redirect.headers.get("location"));
  assert.equal(callback.origin, origin);
  return { path: callback.pathname + callback.search, cookie };
}

export async function signIn(app, name = "Sam", target = app.url) {
  if (app.dir.person) await app.dir.person(name);
  else app.dir.config.person = name;
  const { cookie, path } = await attempt(app.url, app.origin, app.dir.authorize);
  const response = await fetch(target + path, { redirect: "manual", headers: { cookie } });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), "/?signin=complete");
  const key = response.headers
    .getSetCookie()
    .find((s) => s.startsWith("__Host-notesense-repository="));
  for (const flag of [/HttpOnly/i, /Secure/i, /SameSite=Lax/i, /Path=\//i]) assert.match(key, flag);
  const headers = { cookie: key.split(";")[0], origin: app.origin ?? app.url };
  const read = async (path, data, status = 200, extra = {}, base = app.url) => {
    const result = await fetch(base + "/api/v2" + path, {
      method: data ? "POST" : "GET",
      headers: { ...headers, ...(data && { "content-type": "application/json" }), ...extra },
      ...(data && { body: JSON.stringify(data) }),
    });
    const rawPayload = Buffer.from(await result.arrayBuffer());
    assert.equal(
      result.status,
      status,
      path.split("?")[0] + " " + rawPayload.toString("utf8", 0, 200),
    );
    assert.equal(result.headers.get("cache-control"), "private, no-store");
    return { rawPayload, headers: result.headers, json: () => JSON.parse(rawPayload) };
  };
  const { enabled, session } = (await read("/session")).json();
  assert.equal(enabled, true);
  assert.deepEqual(Object.keys(session).sort(), ["author", "context", "csrf", "epoch"]);
  Object.assign(headers, { "x-context": session.context, "x-csrf": session.csrf });
  return { session, headers, read };
}
