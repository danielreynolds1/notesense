import test from "node:test";
import assert from "node:assert/strict";
import { excerpt, fold, queryText } from "../src/normalise";

test("full case folding preserves accents, punctuation and literal special characters", () => {
  assert.equal(queryText("  Straße "), "strasse");
  assert.equal(fold("Café"), fold("CAFE\u0301"));
  assert.notEqual(fold("CAFE"), fold("Café"));
  assert.equal(fold("Σςσ"), "σσσ");
  assert.equal(fold('𐐀%_"'), '𐐨%_"');
  assert.throws(() => queryText("  "));
});
test("a match after expanding folds maps back to complete original graphemes", () => {
  const display = "👩🏾‍💻ß".repeat(90) + "Straße Cafe\u0301 𐐀" + "👩🏾‍💻".repeat(60);
  const text = excerpt(display, fold(display), queryText("STRASSE CAFÉ 𐐨"));
  assert(text.includes("Straße Cafe\u0301 𐐀"));
  assert(text.startsWith("…") && text.endsWith("…"));
  for (const symbol of "👩🏾‍💻") assert(!text.replaceAll("👩🏾‍💻", "").includes(symbol));
  assert.equal(excerpt("Love 100%", "love 100%", "%"), "Love 100%");
});
