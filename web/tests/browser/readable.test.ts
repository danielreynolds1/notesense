import { expect, test, vi } from "vitest";
import { prepareDocument } from "../../src/importer/client";
import { printed, readable } from "../../src/importer/readable";
import worksheet from "../fixtures/worksheet.html?raw";
import lesson from "../fixtures/lesson.md?raw";
import hostile from "../fixtures/untrusted.html?raw";

async function extract(input: string, format: "html" | "markdown") {
  const source = { name: "not-searchable", format, bytes: new TextEncoder().encode(input) };
  const { revision } = await prepareDocument(source, new AbortController().signal);
  const snapshot = structuredClone(revision.layout);
  const records = printed(revision.layout);
  const fragments = readable(source, records);
  expect(revision.layout).toEqual(snapshot);
  expect(() => readable(source, [...records, { kind: "run", text: "unexpected" }])).toThrow();
  return fragments;
}
test("shared converter agrees with saved HTML and Markdown through wrapping and images", async () => {
  for (const [text, format] of [
    [worksheet, "html"],
    [lesson, "markdown"],
  ] as const) {
    const result = await extract(text, format);
    expect(result).toContain("Circle the highest value.");
    expect(result.join(" ")).not.toMatch(
      /Q2|base64|Three increasing bars|example.invalid|not-searchable/,
    );
    expect(result).toContain("Measuring growth");
  }
});
test("preserve literal code, nested labels and cell boundaries", async () => {
  const html = await extract(
    '<p style="width: 49px">Dol<b>phin</b> swims</p><table><tr><td>Dol</td><td>phin</td></tr></table><p>Blue<br>whale</p><pre>keep   spaces\nnext</pre>',
    "html",
  );
  expect(html).toEqual(["Dolphin swims", "Dol", "phin", "Blue", "whale", "keep   spaces", "next"]);
  const md = await extract(
    "{#private-marker}\n[Dol**phin**](https://not-a-term.invalid)\n\n`<em>label</em>`",
    "markdown",
  );
  expect(md).toEqual(["Dolphin", "<em>label</em>"]);
});
test("a visible placeholder is text, tiny or discarded attributes are not", async () => {
  const input =
    '<p data-id="ignored">Hello <img src="https://foreign.invalid" alt="Fallback caption"> world <img width="8" height="8" alt="Hidden label"></p>';
  const result = await extract(input, "html");
  expect(result).toEqual(["Hello ", "Fallback caption", "world "]);
  const send = vi.spyOn(window, "fetch");
  try {
    const text = (await extract(hostile, "html")).join(" ");
    expect(text).toContain("Keep the link label");
    expect(text).not.toMatch(/worksheet-canary|localStorage|url\(|Submit answers/);
    expect(send.mock.calls.some((call) => String(call[0]).includes("worksheet-canary"))).toBe(
      false,
    );
  } finally {
    send.mockRestore();
  }
});
