import test from "node:test";
import assert from "node:assert/strict";
import { documentPage } from "../../web/tests/fixtures/documentPage";
import { issuer, login, service } from "./connected";
import { temporary } from "./helpers";
import { seedPage } from "./pages";
import { foreign, request } from "./isolation";
import { openLibrary } from "../src/database";

test("pin metadata, items and downloads to one authorised page version", async (t) => {
  const root = temporary(t);
  const provider = await issuer();
  const app = service(root, provider);
  try {
    const a = await login(app);
    provider.config.subject = "Bob";
    const b = await login(app);
    const db = openLibrary(root, a.account.owner);
    try {
      const { head, objects } = await seedPage(db, { title: "A's page", page: documentPage() });
      const page = { url: "/api/v1/pages/page?manifest=1" };
      const items = {
        url: "/api/v1/pages/page/items",
        method: "POST" as const,
        payload: { version: head.version, items: [["notes", "sketch"]] },
      };
      const object = objects[0]!;
      const download = {
        url: "/api/v1/pages/page/objects/" + object.upload.id + "?version=" + head.version,
      };
      for (const route of [page, items, download]) await foreign(app, a, b, route);
      const metadata = await request(app, a, page);
      assert.equal(metadata.headers.etag, '"' + head.version + '"');
      assert.deepEqual(metadata.json().items, []);
      const response = await request(app, a, items);
      assert.deepEqual(
        response.json().map(([layer, i]: [string, { id: string }]) => [layer, i.id]),
        items.payload.items,
      );
      const bytes = await request(app, a, download);
      assert.equal(bytes.headers["content-type"], "application/octet-stream");
      assert.equal(bytes.headers["x-content-type-options"], "nosniff");
      assert.equal(bytes.headers["content-disposition"], "attachment");
      assert.deepEqual(bytes.rawPayload, Buffer.from(object.bytes));
      assert.equal(
        (await request(app, a, { url: download.url.replace(object.upload.id, "foreign") }))
          .statusCode,
        404,
      );
      db.exec("UPDATE pages SET version='new'");
      for (const stale of [download, items, { url: page.url + "&version=" + head.version }]) {
        const reply = await request(app, a, stale);
        assert.equal(reply.statusCode, 412, reply.body);
        assert.deepEqual(reply.json(), { code: "stale" });
      }
    } finally {
      db.close();
    }
  } finally {
    await app.close();
    await provider.close();
  }
});
