import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  dynamics,
  testGroup,
  operatorCommand,
  temporary,
} from "../../../server/dist/tests/service.js";
import { launch } from "./fixture.mjs";
import { signIn } from "./reader.mjs";
import { openReview } from "../../operator/review.mjs";
import { bearingWithSetup } from "../fixtures/bearing.mjs";

test("a publisher reviews the complete bearing report, an administrator grants access, and the reader can revisit both editions", async (t) => {
  const app = await launch(t),
    { operator } = app;
  const dir = temporary(t),
    file = join(dir, "bearing.html");
  writeFileSync(file, bearingWithSetup());
  const sam = (await signIn(app, "Sam")).read,
    mei = (await signIn(app, "Mei")).read;
  function environment(credentials) {
    const path = join(dir, credentials.id);
    writeFileSync(path, JSON.stringify(credentials), { mode: 0o600 });
    return { NOTESENSE_OPERATOR_FILE: path, NOTESENSE_SOCKET: operator.options.socket };
  }
  const admin = environment(operator.admin),
    publisher = environment(operator.publisher);
  let approved;
  const publish = (head, source, accept = true) =>
    operatorCommand(
      ["publish", "VIB-17", "vib", head, "Bearing vibration", source],
      publisher,
      async (input) => {
        const review = await openReview(input, true);
        approved = review.report;
        return {
          ...review,
          confirm: async (stage) => {
            const confirmation = review.confirm(stage);
            const { page } = review;
            await page
              .getByRole("heading", { name: /VIB-17 · Bearing vibration/ })
              .waitFor({ timeout: 5000 });
            await page.getByText(head === "new" ? /New report/ : /Correct revision/).waitFor();
            assert((await page.locator("canvas").boundingBox()).width > 600);
            await page
              .getByRole("button", { name: accept ? "Publish approved report" : "Cancel" })
              .click();
            return confirmation;
          },
        };
      },
    );
  assert.equal((await publish("new", file, false)).cancelled, true);
  assert.equal((await operatorCommand(["inspect", "VIB-17"], admin)).pages.length, 0);
  const first = await publish("new", file);
  await sam("/pages/vib", undefined, 404);
  const original = approved;
  const state = await operatorCommand(["inspect", "VIB-17"], admin);
  await operatorCommand(
    ["grants", "VIB-17", state.epoch, state.expected, "allowed", dynamics, testGroup],
    admin,
  );
  const second = await publish(first.revision, "tests/fixtures/bearing-vibration.md");
  assert.equal(second.ordinal, 2);
  assert.equal(original.assets.length, 2);
  assert.equal(original.layout.regions.find((r) => r.key === "bearing-rms").bounds.right, 400);
  assert.equal(original.layout.regions.find((r) => r.key === "vibration-trace").bounds.left, -393);
  assert(original.layout.drawings.some((d) => d.kind === "image" && d.alt.includes("housing")));
  for (const read of [sam, mei]) {
    const page = (await read("/pages/vib")).json();
    assert.equal(page.latest, second.revision);
    for (const r of [original, approved]) {
      const prefix = "/pages/vib/revisions/" + r.id + "/resources/";
      assert.deepEqual((await read(prefix + "layout")).json(), r.layout);
      for (const image of r.assets)
        assert.deepEqual(
          (await read(prefix + image.id)).rawPayload,
          Buffer.from(image.bytes, "base64"),
        );
      await read(prefix + "source", undefined, 404);
    }
  }
});
