import { expect, test } from "vitest";
import { decodePage, encodeItem, encodePage } from "../../src/storage/document";
import { codecExamples } from "../fixtures/codec";

test("uses the same lossless page contract as the service", () => {
  const { valid, invalid } = codecExamples();
  for (const input of valid) expect(encodePage(decodePage(input), encodeItem)).toEqual(input);
  for (const input of invalid) expect(() => decodePage(input)).toThrow();
});
