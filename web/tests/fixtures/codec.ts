import { encodePage, encodeItem } from "../../src/storage/document";
import { documentPage } from "./documentPage";
import { mixedPage } from "./mixed";

export function codecExamples() {
  const valid = [mixedPage(), documentPage("second")].map((page) =>
    encodePage({ title: "Same title", page }, encodeItem),
  );
  const [white, sheet] = valid;
  const layer = white!.page.layers[0]!;
  const duplicate = { ...layer, items: [...layer.items, ...layer.items] };
  const unknown = { ...sheet, formatVersion: 3 };
  const background = sheet!.page.background;
  if (background.kind !== "document") throw new Error("Expected a document fixture");
  const first = background.revisions[0]!;
  return {
    valid,
    invalid: [
      unknown,
      { ...white, page: { ...white!.page, layers: [duplicate] } },
      {
        ...sheet,
        page: {
          ...sheet!.page,
          background: { ...background, revisions: [{ ...first, assets: [] }] },
        },
      },
      {
        ...sheet,
        page: {
          ...sheet!.page,
          background: { ...background, revisions: background.revisions.slice(1) },
        },
      },
      {
        ...white,
        page: {
          ...white!.page,
          layers: [{ ...layer, items: [{ ...layer.items[0], points: [{ x: Infinity, y: 1 }] }] }],
        },
      },
    ],
  };
}
