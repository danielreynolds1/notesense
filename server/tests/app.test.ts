import { temporary } from "./helpers";
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { createServer } from "../src/app";

test("same origin for the editor and the service", async (t) => {
  const app = createServer({ webRoot: resolve("../web/dist"), data: temporary(t) });
  t.after(() => app.close());
  assert.equal((await app.inject("/")).statusCode, 200);
  assert.deepEqual((await app.inject("/api/v1/health")).json(), { ready: true });
});
