import { test } from "node:test";
import assert from "node:assert/strict";
import { decodePage, encodeItem, encodePage } from "../../web/src/storage/document";
import { codecExamples } from "../../web/tests/fixtures/codec";
import { eraseStrokes } from "../../web/src/model/page";

test("read and edit the browser fixtures without a DOM, loading files or rewriting the input", () => {
  const { valid, invalid } = codecExamples();
  assert.equal(typeof document, "undefined");
  for (const input of valid) {
    const original = structuredClone(input);
    const decoded = decodePage(input);
    const edited = eraseStrokes(decoded.page, "notes", new Set(["line", "sketch"]));
    assert.notEqual(edited, decoded.page);
    assert.deepEqual(structuredClone(encodePage(decoded, encodeItem)), original);
    assert.deepEqual(input, original);
  }
  for (const input of invalid) assert.throws(() => decodePage(input));
});
