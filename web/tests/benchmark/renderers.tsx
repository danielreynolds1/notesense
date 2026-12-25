import { useLayoutEffect, useRef, type ComponentProps } from "react";
import type { ProjectedItem } from "../../src/editor/selectors";
import { LayerStack as SvgStack } from "../../src/ui/viewport/LayerStack";

export type StackProps = ComponentProps<typeof SvgStack>;

// The benchmark build redirects only PageViewport's relative LayerStack import here.
// Both renderers use the production editor, input, projection, culling and brush settings.
export const probe = {
  renderer: "svg" as "svg" | "canvas",
  committed: null as ((props: StackProps) => void) | null,
};

export function LayerStack(props: StackProps) {
  useLayoutEffect(() => probe.committed?.(props));
  return probe.renderer === "svg" ? <SvgStack {...props} /> : <CanvasStack {...props} />;
}

function paint(context: CanvasRenderingContext2D, { item, position, size }: ProjectedItem) {
  if (item.kind !== "stroke") throw new Error("This reference renderer only benchmarks ink");
  const { bounds, brush, points } = item;
  const zoom = size.width / (bounds.right - bounds.left);
  const x = position.x - bounds.left * zoom;
  const y = position.y - bounds.top * zoom;
  context.globalAlpha = brush.opacity;
  context.beginPath();
  if (points.length === 1) {
    context.fillStyle = brush.colour;
    context.arc(
      x + points[0].x * zoom,
      y + points[0].y * zoom,
      (brush.width * zoom) / 2,
      0,
      2 * Math.PI,
    );
    context.fill();
  } else {
    context.strokeStyle = brush.colour;
    context.lineWidth = brush.width * zoom;
    for (const point of points) context.lineTo(x + point.x * zoom, y + point.y * zoom);
    // One stroke call applies opacity once, even on retraced portions of the path.
    context.stroke();
  }
}

function CanvasStack({ layers, draft }: StackProps) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext("2d");
    if (!canvas || !context) throw new Error("Canvas 2D is unavailable");
    const width = canvas.clientWidth;
    const height = canvas.clientHeight;
    const scale = devicePixelRatio;
    if (canvas.width !== width * scale) canvas.width = width * scale;
    if (canvas.height !== height * scale) canvas.height = height * scale;
    context.setTransform(scale, 0, 0, scale, 0, 0);
    context.clearRect(0, 0, width, height);
    context.lineJoin = "round";
    context.lineCap = "round";
    for (const layer of layers) {
      const preview = draft?.layerId === layer.id ? draft : null;
      for (const entry of layer.items) {
        if (!preview?.omitted?.has(entry.item.id)) paint(context, entry);
      }
      if (preview?.stroke) paint(context, preview.stroke);
    }
  });
  return <canvas ref={ref} aria-hidden="true" className="size-full" />;
}
