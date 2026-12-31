import assert from "node:assert/strict";
import { readFileSync, writeFileSync } from "node:fs";
import { VERSION, lookupFolding } from "unicode-case-folding";
import { fold } from "../../src/repository/fold.ts";

// Export the same full mapping as the editor, including expanding folds.
// Layer names use ECMAScript default lowercase, with contextual final sigma.
const lines = [
  "# Unicode full folding " + VERSION + ", ECMAScript lowercase " + process.versions.unicode,
];
for (let n = 0; n <= 0x10ffff; n++) {
  const source = String.fromCodePoint(n),
    full = lookupFolding(n),
    lower = source.toLowerCase();
  if (!full && source === lower) continue;
  const points = (s) => [...s].map((c) => c.codePointAt(0).toString(16)).join(",");
  lines.push(
    [points(source), points(full ? String.fromCodePoint(...full) : source), points(lower)].join(
      " ",
    ),
  );
}
for (const [name, regex] of [
  ["cased", /\p{Cased}/u],
  ["ignorable", /\p{Case_Ignorable}/u],
]) {
  let start = -1;
  for (let n = 0; n <= 0x10ffff; n++) {
    if (regex.test(String.fromCodePoint(n))) {
      if (start < 0) start = n;
    } else if (start >= 0) {
      lines.push([name, start.toString(16), (n - 1).toString(16)].join(" "));
      start = -1;
    }
  }
}
const examples = [
  "Straße",
  "Σςσ",
  "ΟΣ",
  "ΣΣ́",
  "ΣΣΆ",
  "ΔΟΣ'1",
  "ßẞ",
  "İ",
  "Iı",
  '𐐀%_"',
  "Cafe\u0301",
  "CAFÉ",
  "ꭰᎠ",
  "ΩAあǅ",
  "ﬀ",
  "Dolphin",
];
for (const [name, content] of [
  ["src/Domain/Unicode.txt", lines.join("\n") + "\n"],
  [
    "tests/fixtures/fold.json",
    JSON.stringify(
      examples.map((text) => [text, fold(text), text.toLowerCase()]),
      null,
      2,
    ) + "\n",
  ],
]) {
  const path = new URL("../../../backend/" + name, import.meta.url);
  if (process.argv.includes("--update")) writeFileSync(path, content);
  else assert.equal(readFileSync(path, "utf8"), content);
}
