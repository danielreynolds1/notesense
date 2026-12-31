import assert from "node:assert/strict";
import test from "node:test";
import { dynamics, testGroup } from "./directory.mjs";
import { pipeline } from "./pipeline.mjs";
import { create, reviewer } from "./review.mjs";
import { job, service } from "./service.mjs";

test("Aspire samples are searchable, editable and journalled only once", async (t) => {
  const app = await service(t, { NOTESENSE_SAMPLE_GROUP: dynamics });
  const sam = await reviewer(app);
  const pages = (await sam.call("/pages")).rows;
  assert.deepEqual(pages.map((page) => page.id).sort(), ["bearing", "bracket", "cooling"]);
  assert.equal((await sam.find("chamber")).rows[0].id, "cooling");
  const mei = await reviewer(app, "Mei");
  assert.deepEqual((await mei.call("/pages")).rows, []);
  assert.equal((await job(app.env, "checkpoint")).position, 1);

  await sam.save(create(sam.layer, "My review"));
  const view = await sam.view();
  const checkpoint = await job(app.env, "checkpoint");
  assert.deepEqual(await job(app.env, "setup"), checkpoint);
  assert.deepEqual(await sam.view(), view);
});

test("enabling samples on a populated installation preserves existing reports and access", async (t) => {
  const app = await service(t);
  const existing = pipeline(app, "CUSTOM", "original");
  await existing.submit({ title: "Original report" });
  await existing.grant([testGroup]);
  const checkpoint = await job(app.env, "checkpoint");
  assert.deepEqual(await job({ ...app.env, NOTESENSE_SAMPLE_GROUP: dynamics }, "setup"), checkpoint);
  const sam = await reviewer(app);
  assert.deepEqual((await sam.call("/pages")).rows, []);
  const mei = await reviewer(app, "Mei");
  assert.equal((await mei.call("/pages")).rows[0].title, "Original report");
});
