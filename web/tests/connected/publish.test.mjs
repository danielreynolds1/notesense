import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { launch, bearing, correction } from "./fixture.mjs";
import { signIn } from "./reader.mjs";

test("a pipeline publishes both bearing editions and only granted readers can retrieve their exact assets", async (t) => {
  const app = await launch(t);
  const sam = (await signIn(app, "Sam")).read;
  const mei = (await signIn(app, "Mei")).read;
  const jo = (await signIn(app, "Jo")).read;
  const first = await app.publish(bearing());
  await sam("/pages/vib", undefined, 404);
  await app.grants();

  async function verifyAssets(read, revision) {
    const path = "/pages/vib/revisions/" + revision;
    const descriptor = (await read(path)).json();
    assert.equal(descriptor.id, revision);
    const bytes = new Map();
    for (const asset of [descriptor.layout, ...descriptor.images]) {
      const { rawPayload } = await read(path + "/resources/" + asset.id);
      assert.equal(rawPayload.length, asset.bytes);
      assert.equal(createHash("sha256").update(rawPayload).digest("hex"), asset.digest);
      bytes.set(asset.id, rawPayload);
      await jo(path + "/resources/" + asset.id, undefined, 404);
    }
    await read(path + "/resources/source", undefined, 404);
    return bytes;
  }

  const original = await verifyAssets(sam, first.revision);
  assert.equal(original.size, 3);
  const layout = JSON.parse(original.get("layout"));
  assert.equal(layout.regions.find((r) => r.key === "bearing-rms").bounds.right, 400);
  assert.equal(layout.regions.find((r) => r.key === "vibration-trace").bounds.left, -393);
  assert.ok(layout.drawings.some((d) => d.kind === "image" && d.alt.includes("housing")));

  const second = await app.publish(correction());
  assert.equal(second.ordinal, 2);
  const corrected = await verifyAssets(mei, second.revision);
  assert.equal(corrected.size, 2);
  for (const read of [sam, mei]) {
    const page = (await read("/pages/vib")).json();
    assert.equal(page.latest, second.revision);
    assert.deepEqual(
      page.revisions.map((r) => r.id),
      [first.revision, second.revision],
    );
    assert.deepEqual(await verifyAssets(read, first.revision), original);
    assert.deepEqual(await verifyAssets(read, second.revision), corrected);
  }
});
