import { test } from "node:test";
import assert from "node:assert/strict";
import { commitRequest, queryRequest, readRequest } from "../src/repo/contract";
import { encodeItem } from "../../web/src/storage/document";
import { label } from "../../web/tests/fixtures/mixed";
import type { Commit } from "../../web/src/repository/protocol";

const request: Commit = {
  format: 2,
  epoch: "fresh",
  mutation: "save",
  edits: [
    { kind: "create", id: "mine", name: "Findings", audience: "private" },
    { kind: "items", id: "existing", base: "old", remove: ["prev"], put: [[0, encodeItem(label)]] },
  ],
};
test("repository protocol round-trips explicit edits, item lookups and literal queries", () => {
  assert.deepEqual(JSON.parse(JSON.stringify(commitRequest(request))), request);
  const items = { version: "h", items: [["a", "b"]] };
  assert.deepEqual(readRequest(items), items);
  assert.deepEqual(queryRequest({ query: " oLph " }), { query: " oLph " });
});
test("an old document, forged attribution and ambiguous or unknown commands fail closed", () => {
  for (const raw of [
    { ...request, owner: "x" },
    { ...request, format: 1 },
    { ...request, order: ["mine"] },
    { formatVersion: 2, layers: [] },
    { ...request, edits: [] },
    { ...request, edits: [{ ...request.edits[0], author: "Sam" }] },
    { ...request, edits: [{ ...request.edits[0], audience: "hidden" }] },
    { ...request, edits: [request.edits[0], request.edits[0]] },
  ])
    assert.throws(() => commitRequest(raw));
  assert.throws(() => queryRequest({ query: "hi", groups: ["a"] }));
  assert.throws(() => readRequest({ items: [["a", "b"]], version: "h", owner: "x" }));
});
