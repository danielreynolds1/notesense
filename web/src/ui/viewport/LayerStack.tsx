import { Fragment, memo, type ReactNode } from "react";
import type { ProjectedItem, ProjectedLayer } from "../../editor/selectors";
import type { NoteItem } from "../../model/page";

export type RenderItem = (item: NoteItem) => ReactNode;

const Ink = memo(function Ink({ item }: { item: NoteItem }) {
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

function positioned({ item, position, size }: ProjectedItem, renderItem?: RenderItem) {
  return (
    <div
      key={item.id}
      className="absolute"
      style={{ left: position.x, top: position.y, width: size.width, height: size.height }}
    >
      {renderItem ? renderItem(item) : <Ink item={item} />}
    </div>
  );
}

const Committed = memo(function Committed({
  layer,
  renderItem,
  omitted,
}: {
  layer: ProjectedLayer;
  renderItem: RenderItem | undefined;
  omitted: ReadonlySet<string> | undefined;
}) {
  return layer.items.map((entry) =>
    omitted?.has(entry.item.id) ? null : positioned(entry, renderItem),
  );
});

type LayerStackProps = {
  layers: readonly ProjectedLayer[];
  renderItem: RenderItem | undefined;
  draft: { layerId: string; stroke?: ProjectedItem; omitted?: ReadonlySet<string> } | null;
};

export function LayerStack({ layers, renderItem, draft }: LayerStackProps) {
  return layers.map((layer) => (
    <Fragment key={layer.id}>
      <Committed
        layer={layer}
        renderItem={renderItem}
        omitted={draft?.layerId === layer.id ? draft.omitted : undefined}
      />
      {draft?.layerId === layer.id && draft.stroke && positioned(draft.stroke, renderItem)}
    </Fragment>
  ));
}
