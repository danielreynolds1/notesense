import type { Bounds } from "./geometry";

export type Region = Readonly<{ key: string; bounds: Bounds }>;
export type Attachment = Readonly<{ key: string; reference: string }>;
export type Illustration = Readonly<{
  id: string;
  bytes: Uint8Array;
  width: number;
  height: number;
}>;

// Glyph coordinates use em units with positive y pointing up. No source markup
// or path strings are interpreted by the painter.
export type PathCommand =
  | readonly ["M" | "L", number, number]
  | readonly ["Q", number, number, number, number]
  | readonly ["C", number, number, number, number, number, number]
  | readonly ["Z"];
export type Outline = readonly PathCommand[];
export type Drawing = Readonly<
  { bounds: Bounds } & (
    | { kind: "rect"; colour: string }
    | { kind: "image"; asset: string | null; alt: string }
    | {
        kind: "run";
        text: string;
        colour: string;
        size: number;
        glyphs: readonly (readonly [index: number, x: number, baseline: number])[];
      }
  )
>;

export type Layout = Readonly<{
  version: 1;
  bounds: Bounds;
  drawings: readonly Drawing[];
  outlines: readonly Outline[];
  regions: readonly Region[];
}>;

export type Source = Readonly<{ name: string; format: "html" | "markdown"; bytes: Uint8Array }>;
// The shared viewer receives approved drawings and images without the original upload.
export type DisplayRevision = Readonly<{
  id: string;
  source: Pick<Source, "name">;
  warnings: readonly string[];
  layout: Layout;
  assets: readonly Illustration[];
}>;
export type DocumentRevision = DisplayRevision & Readonly<{ source: Source }>;
export type DocumentBackground = Readonly<{
  kind: "document";
  revisions: readonly DisplayRevision[];
}>;
export type Background = Readonly<{ kind: "white" }> | DocumentBackground;

export function selectedRevision(background: Background, id?: string | null) {
  if (background.kind === "white") return undefined;
  return background.revisions.find((r) => r.id === id) ?? background.revisions.at(-1);
}
