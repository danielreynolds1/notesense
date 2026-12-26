import assert from "node:assert/strict";
import { test } from "node:test";
import { publication } from "../src/contract";
import { preconditions, type Command } from "../../web/src/sync/protocol";

const command: Command = {
  action: "update",
  id: "page",
  epoch: "epoch",
  mutation: "attempt",
  base: "server-version",
};
const patch = { formatVersion: 2, layers: [], append: [] };
test("the write identity, server version and document format travel separately", () => {
  const headers = preconditions(command);
  assert.deepEqual(publication("update", "page", headers, patch), { command, patch });
  for (const key of ["revision", "writeId", "edition", "generation", "version"]) {
    assert.throws(() => publication("update", "page", headers, { ...patch, [key]: 7 }), {
      code: "unsupported",
    });
  }
  assert.throws(() => publication("update", "page", headers, { ...patch, formatVersion: 3 }), {
    code: "unsupported",
  });
  assert.throws(() => publication("update", "page", headers, { ...patch, layers: "oops" }), {
    code: "invalid",
  });
});
test("every lifecycle transition requires the right precondition", () => {
  const h = preconditions(command);
  const fresh = preconditions({ ...command, base: null });
  assert.throws(() => publication("create", "page", h, patch), { code: "precondition" });
  for (const action of ["trash", "restore", "update"] as const) {
    for (const value of [fresh, { ...h, "if-match": "*" }, { ...h, "if-match": undefined }]) {
      assert.throws(() => publication(action, "page", value, null), { code: "precondition" });
    }
  }
  assert.equal(
    publication("create", "page", fresh, { ...patch, title: "Page", order: ["one"] }).command.base,
    null,
  );
  assert.throws(() => publication("trash", "page", h, patch), { code: "invalid" });
});
