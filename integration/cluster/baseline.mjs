import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { testApp, pods, saveState, sql } from "./client.mjs";
import { testGroup, dynamics } from "../directory.mjs";
import { pipeline } from "../pipeline.mjs";
import { reviewer, note, items, create, stroke } from "../review.mjs";
import { verifyCases } from "../workload.mjs";
import { bearingWithSetup } from "../../web/tests/fixtures/bearing.mjs";

const [A, B] = pods(),
  a = testApp(A),
  b = testApp(B);
assert.ok(A && B);
const before = await verifyCases(a, false);
const id = "Continuity-" + randomUUID().slice(0, 8),
  page = id + "-worksheet";
const api = pipeline(a, id, page);
const { revision } = await api.submit({ source: bearingWithSetup(), title: "Machine support" });
const { grantVersion } = await api.grant([testGroup, dynamics]);
const user = await reviewer(b, "Mei", page);
const initial = await user.save(create(user.layer, "Shared inspection"));
const old = note(user.layer, "Superseded factory observation");
const version = await user.save(
  items(user.layer, initial, [
    [0, old],
    [1, stroke(user.layer, "region", { reference: revision, key: "vibration-trace" })],
  ]),
);
const sam = await reviewer(a, "Sam", page);
assert.equal((await sam.find("factory observation")).rows[0].id, page);
const privateLayer = sam.layer + "-personal";
const personal = await sam.save(create(privateLayer, "Reminder", "private"));
await sam.save(items(privateLayer, personal, [[0, note(privateLayer, "Sam only scratchpad")]]));
assert.deepEqual((await user.find("Sam only")).rows, []);
const { since } = await user.call("/changes");
const after = (await user.find("Test")).after;
assert.ok(after && since);
const position = Number(sql("SELECT confirmed FROM repository WHERE confirmed=position"));
saveState("before", {
  before,
  id,
  page,
  revision,
  grantVersion,
  old: old.id,
  layer: user.layer,
  version,
  position,
  since,
  after,
});
console.log(
  JSON.stringify({
    position,
    referenceCases: Object.keys(before).length,
    granted: true,
    boundToRegion: true,
    privateNote: true,
  }),
);
