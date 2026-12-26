import type { FastifyInstance, InjectOptions } from "fastify";
import assert from "node:assert/strict";
import type { login } from "./connected";

export type User = Awaited<ReturnType<typeof login>>;
export function request(app: FastifyInstance, user: User, options: InjectOptions) {
  return app.inject({
    ...options,
    cookies: user.cookies,
    headers: { ...user.headers, ...options.headers },
  });
}
export async function isolated(app: FastifyInstance, a: User, b: User, options: InjectOptions) {
  const denied = async (input: InjectOptions, status: number) => {
    const response = await app.inject(input);
    assert.equal(response.statusCode, status, options.url + " " + response.body);
    assert.equal(response.headers["cache-control"], "private, no-store");
    assert.deepEqual(response.json(), { code: status === 401 ? "sign_in" : "forbidden" });
  };
  // Fastify's disabled logger uses one no-op for every level.
  assert.equal(app.log.level, undefined);
  assert.equal(app.log.info, app.log.error);
  await denied(options, 401);
  await denied(
    { ...options, cookies: b.cookies, headers: { ...options.headers, ...a.headers } },
    401,
  );
  if (options.method && options.method !== "GET") {
    for (const extra of [{ origin: "https://foreign.test" }, { "x-csrf": "wrong" }])
      await denied(
        { ...options, cookies: a.cookies, headers: { ...options.headers, ...a.headers, ...extra } },
        403,
      );
  }
}
export async function foreign(app: FastifyInstance, a: User, b: User, options: InjectOptions) {
  await isolated(app, a, b, options);
  const response = await request(app, b, options);
  assert.equal(response.statusCode, 404, options.url + " " + response.body);
  assert.deepEqual(response.json(), { code: "missing" });
  assert.equal(response.headers["cache-control"], "private, no-store");
}
