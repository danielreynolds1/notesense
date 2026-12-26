import assert from "node:assert/strict";
import { test } from "node:test";
import { chunkBytes, type Upload } from "../../web/src/sync/protocol";
import { sha256, stage, progress, stagingMs } from "../src/uploads";
import { openLibrary } from "../src/database";
import { library } from "./pages";
import { temporary } from "./helpers";
import { login, issuer, service } from "./connected";
import { foreign, isolated, request } from "./isolation";

const data = Buffer.alloc(chunkBytes + 4, 0x61);
const first = data.subarray(0, chunkBytes),
  last = data.subarray(chunkBytes);
const upload: Upload = {
  id: "object",
  page: "page",
  edition: "edition",
  bytes: data.length,
  digest: sha256(data),
  kind: "source",
};

test("staging survives restart, bad retries and quota, then expires and can restart", (t) => {
  const root = temporary(t);
  const { db, owner } = library(root);
  assert.throws(() => stage(db, upload, 0, first, 0, 4), { code: "quota" });
  assert.throws(() => stage(db, upload, 0, last, 0), { code: "invalid" });
  const partial = stage(db, upload, 1, last, 0);
  assert.deepEqual(partial, { parts: [1], complete: false });
  db.close();
  const again = openLibrary(root, owner);
  try {
    assert.deepEqual(stage(again, upload, 1, last, 1), partial);
    assert.throws(() => stage(again, upload, 1, Buffer.alloc(4), 1), { code: "replay" });
    assert.throws(() => stage(again, { ...upload, page: "another" }, 1, last, 1), {
      code: "missing",
    });
    assert.throws(() => stage(again, { ...upload, kind: "layout" }, 1, last, 1), {
      code: "replay",
    });
    assert.throws(() => stage(again, upload, 0, Buffer.alloc(chunkBytes), 1), { code: "invalid" });
    assert.throws(() => progress(again, "object", "page", "edition", 1), { code: "missing" });
    stage(again, upload, 0, first, 2);
    assert.equal(stage(again, upload, 1, last, 3).complete, true);
    assert.equal(stage(again, upload, 1, last, 3).complete, true);
    assert.throws(() => stage(again, upload, 1, Buffer.alloc(4), 4), { code: "replay" });
    assert.throws(() => progress(again, "object", "page", "edition", 2 + stagingMs), {
      code: "missing",
    });
    assert.deepEqual(stage(again, upload, 1, last, 2 + stagingMs), partial);
  } finally {
    again.close();
  }
});

test("progress is private, page scoped and only acknowledges verified bytes", async (t) => {
  const idp = await issuer();
  const app = service(temporary(t), idp);
  try {
    const a = await login(app);
    idp.config.subject = "Bob";
    const b = await login(app);
    const path = "/api/v1/uploads/object",
      info = "?page=page&edition=edition";
    const put = (part: number, payload: Buffer) => ({
      url:
        path +
        "/parts/" +
        part +
        info +
        "&kind=source&digest=" +
        upload.digest +
        "&bytes=" +
        data.length,
      method: "PUT" as const,
      headers: { "content-type": "application/octet-stream" },
      payload,
    });
    await isolated(app, a, b, put(0, first));
    const initial = await request(app, a, put(0, first));
    assert.equal(initial.statusCode, 200, initial.body);
    const get = { url: path + info };
    await foreign(app, a, b, get);
    assert.deepEqual((await request(app, a, get)).json(), { parts: [0], complete: false });
    assert.equal(
      (await request(app, a, { url: path + info.replace("=page", "=other") })).statusCode,
      404,
    );
    assert.equal((await request(app, a, put(1, last))).json().complete, true);
  } finally {
    await app.close();
    await idp.close();
  }
});
