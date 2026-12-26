import { caseFold } from "unicode-case-folding";
import { ensure } from "./contract";

export function fold(text: string) {
  return /^\p{ASCII}*$/u.test(text)
    ? text.toLowerCase()
    : caseFold(text.normalize("NFC")).normalize("NFC");
}
export function queryText(text: unknown) {
  ensure(typeof text === "string" && text.trim() && !text.includes("\0"));
  return fold(text.trim());
}

const graphemes = new Intl.Segmenter("und", { granularity: "grapheme" });

// FTS offsets belong to the folded text. Reconstruct original offsets only
// for the small set of returned matches. A fold can expand a single cluster.
export function excerpt(display: string, normalised: string, query: string) {
  const at = normalised.indexOf(query);
  ensure(at >= 0, "unavailable");
  if (display.length <= 160) return display;
  const pieces = graphemes.segment(display);
  let start = at,
    end = at + query.length;
  if (!/^\p{ASCII}*$/u.test(display)) {
    let folded = 0,
      found = false;
    for (const { index, segment } of pieces) {
      folded += fold(segment).length;
      if (!found && folded > at) {
        start = index;
        found = true;
      }
      if (folded >= at + query.length) {
        end = index + segment.length;
        break;
      }
    }
  }
  const left = pieces.containing(Math.max(0, start - 44))!.index;
  const last = pieces.containing(Math.min(display.length - 1, start + 112, end + 44))!;
  const right = last.index + last.segment.length;
  return (left ? "…" : "") + display.slice(left, right) + (right < display.length ? "…" : "");
}
