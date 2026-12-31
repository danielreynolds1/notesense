import { create, registerFormat, type Font } from "fontkit/core";
import { WOFF2Font } from "fontkit/formats/WOFF2Font";
import regular from "@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff2?inline";
import bold from "@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff2?inline";
import italic from "@fontsource/noto-sans/files/noto-sans-latin-400-italic.woff2?inline";
import boldItalic from "@fontsource/noto-sans/files/noto-sans-latin-700-italic.woff2?inline";
import mono from "@fontsource/noto-sans-mono/files/noto-sans-mono-latin-400-normal.woff2?inline";

registerFormat(WOFF2Font);
const faces = { regular, bold, italic, boldItalic, mono };
export type Face = keyof typeof faces;
const cache = new Map<Face, Font>();

// Only bundled static files ever reach the font decoder. Inline them in the
// importer chunk so input cannot trigger font requests.
export function font(face: Face): Font {
  let result = cache.get(face);
  if (!result) {
    const data = faces[face];
    const bytes = Uint8Array.from(atob(data.slice(data.indexOf(",") + 1)), (ch) =>
      ch.charCodeAt(0),
    );
    const loaded = create(bytes);
    if (!("layout" in loaded)) throw new Error("Could not load a bundled font for the report.");
    result = loaded;
    cache.set(face, result);
  }
  return result;
}
