import { test } from "node:test";
import assert from "node:assert/strict";
import { request } from "node:http";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { setTimeout as wait } from "node:timers/promises";
import { start } from "./service.mjs";
import { bearingWithSetup } from "../web/tests/fixtures/bearing.mjs";

const secret = randomUUID();
const headers = { authorization: "Bearer " + secret, "content-type": "application/octet-stream" };
async function converter(t, extra = {}) {
  const server = await start("Converter.Cli", { NOTESENSE_CONVERTER_SECRET: secret, ...extra });
  t.after(server.close);
  return server.url;
}
async function send(url, body, format = "html", auth = headers) {
  const r = await fetch(url + "/convert/" + format, { method: "POST", headers: auth, body });
  return { status: r.status, data: await r.json() };
}
test("different conversion processes return identical passive layouts without live links", async (t) => {
  const a = await converter(t),
    b = await converter(t);
  for (const [format, bytes] of [
    ["html", bearingWithSetup()],
    [
      "markdown",
      readFileSync(new URL("../web/tests/fixtures/bearing-vibration.md", import.meta.url)),
    ],
  ]) {
    const first = await send(a, bytes, format);
    assert.equal(first.status, 200);
    assert.deepEqual(await send(b, bytes, format), first);
    assert.deepEqual(
      first.data.layout.regions.map((r) => r.key),
      ["vibration-trace", "bearing-rms"],
    );
  }
  assert.equal((await send(a, "data", "html", {})).status, 401);
  assert.equal((await send(a, "<img src='https://example.invalid/'>")).status, 422);
  assert.equal((await send(a, "<script>alert(7)</script>")).status, 422);
});
test("time limit, overload and disconnect free the slot without a response from aborted work", async (t) => {
  const fast = await converter(t, { NOTESENSE_CONVERSION_TIMEOUT_MS: "5" });
  assert.equal((await send(fast, bearingWithSetup())).status, 503);
  assert.equal((await send(fast, bearingWithSetup())).data.code, "unavailable");
  const api = await converter(t);
  const held = request(api + "/convert/html", { method: "POST", headers });
  held.on("error", () => {});
  held.write("<p>");
  try {
    await wait(150);
    assert.deepEqual(await send(api, "<p>busy</p>"), {
      status: 503,
      data: { code: "busy", field: "file" },
    });
  } finally {
    held.destroy();
  }
  await wait(150);
  assert.equal((await send(api, "<p>ready</p>")).status, 200);
});
