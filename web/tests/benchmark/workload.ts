import { initialTools } from "../../src/editor/tools";
import { createStroke, strokePath, type Stroke } from "../../src/model/ink";
import { appendLayer, createPage, type Page } from "../../src/model/page";

function layered(notes: Stroke[], review: Stroke[]): Page {
  const page = appendLayer(createPage("test", "notes"), "review");
  return {
    ...page,
    layers: page.layers.map((layer) => ({
      ...layer,
      name: layer.id === "notes" ? "Notes" : "Review",
      items: layer.id === "notes" ? notes : review,
    })),
  };
}

// 75 columns by 40 lines fit within 840 by 600 at 100%. At 200% the edges are culled.
export function densePage() {
  const notes = Array.from({ length: 3000 }, (_, i) => {
    const left = ((i % 75) - 37) * 10.5;
    const top = (Math.floor(i / 75) - 19.5) * 14;
    const path = strokePath({ x: left, y: top }, 1);
    for (let n = 1; n < 20; n++) {
      const t = n / 19;
      path.add({
        x: left + 9 * t + 1.5 * Math.sin(t * 7),
        y: top + (3 + (i % 3)) * Math.sin(t * (6 + (i % 7))) + t,
      });
    }
    return createStroke("letter-" + i, initialTools.pen, path.points());
  });
  const review = Array.from({ length: 25 }, (_, i) => {
    const x = -380 + ((i * 73) % 580);
    const y = (Math.floor(i * 1.55) - 19.5) * 14;
    return createStroke("highlight-" + i, initialTools.highlighter, [
      { x, y },
      { x: x + 90, y: y + 1 },
      { x: x + 180, y },
    ]);
  });
  return layered(notes, review);
}

export function colourPage() {
  const dark = { ...initialTools.pen, width: 4 };
  const yellow = initialTools.highlighter;
  return layered(
    [
      createStroke("ink", dark, [
        { x: -140, y: 0 },
        { x: 140, y: 0 },
      ]),
    ],
    [
      createStroke("retrace", yellow, [
        { x: -120, y: 0 },
        { x: 120, y: 0 },
        { x: 0, y: 0 },
      ]),
      createStroke("twice", yellow, [
        { x: 40, y: 0 },
        { x: 100, y: 0 },
      ]),
      createStroke("cross", yellow, [
        { x: -30, y: 30 },
        { x: 30, y: 90 },
        { x: 30, y: 30 },
        { x: -30, y: 90 },
      ]),
    ],
  );
}
