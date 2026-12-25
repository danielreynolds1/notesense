import { memo, type ReactNode } from "react";
import type { ProjectedItem } from "../../editor/selectors";
import type { Stroke } from "../../model/ink";
import type { NoteItem } from "../../model/page";
import { TextContent } from "../text/TextContent";

export type RenderItem = (item: NoteItem) => ReactNode;

const Ink = memo(function Ink({ item }: { item: Stroke }) {
  const { brush, bounds, points } = item;
  const { left, top, right, bottom } = bounds;
  const radius = brush.width / 2;
  return (
    <svg
      aria-hidden="true"
      className="size-full"
      data-stroke-id={item.id}
      viewBox={`0 0 ${right - left} ${bottom - top}`}
      opacity={brush.opacity}
    >
      {points.length === 1 ? (
        <circle cx={radius} cy={radius} r={radius} fill={brush.colour} />
      ) : (
        <path
          d={`M${points.map(({ x, y }) => `${x - left} ${y - top}`).join(" ")}`}
          fill="none"
          stroke={brush.colour}
          strokeWidth={brush.width}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
});

type LayerStackProps = {
  items: readonly ProjectedItem[];
  renderItem: RenderItem | undefined;
};

export function LayerStack({ items, renderItem }: LayerStackProps) {
  return items.map(({ layerId, item, position, size }) => (
    <div
      key={`${layerId}:${item.id}`}
      className="absolute"
      style={{ left: position.x, top: position.y, width: size.width, height: size.height }}
    >
      {renderItem ? (
        renderItem(item)
      ) : item.kind === "stroke" ? (
        <Ink item={item} />
      ) : (
        <TextContent box={item} zoom={size.width / (item.bounds.right - item.bounds.left)} />
      )}
    </div>
  ));
}
