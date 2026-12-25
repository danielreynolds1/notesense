import { Fragment, memo, type ReactNode } from "react";
import type { ProjectedItem, ProjectedLayer } from "../../editor/selectors";
import type { NoteItem } from "../../model/page";
import { visibleRectangle, type Viewport } from "../../model/viewport";

export type RenderItem = (item: NoteItem) => ReactNode;

const Ink = memo(function Ink({ item }: { item: NoteItem }) {
  const { brush, points } = item;
  if (points.length === 1) {
    return (
      <circle
        data-stroke-id={item.id}
        opacity={brush.opacity}
        cx={points[0].x}
        cy={points[0].y}
        r={brush.width / 2}
        fill={brush.colour}
      />
    );
  }
  return (
    <path
      data-stroke-id={item.id}
      opacity={brush.opacity}
      d={`M${points.map(({ x, y }) => `${x} ${y}`).join(" ")}`}
      fill="none"
      stroke={brush.colour}
      strokeWidth={brush.width}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  );
});

function positioned({ item, position, size }: ProjectedItem, renderItem?: RenderItem) {
  if (!renderItem) return <Ink key={item.id} item={item} />;
  return (
    <div
      key={item.id}
      className="absolute"
      style={{ left: position.x, top: position.y, width: size.width, height: size.height }}
    >
      {renderItem(item)}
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
  view: Viewport;
  layers: readonly ProjectedLayer[];
  renderItem: RenderItem | undefined;
  draft: { layerId: string; stroke?: ProjectedItem; omitted?: ReadonlySet<string> } | null;
};

export function LayerStack({ view, layers, renderItem, draft }: LayerStackProps) {
  if (!draft?.stroke && !layers.some((layer) => layer.items.length)) return null;
  const content = layers.map((layer) => (
    <Fragment key={layer.id}>
      <Committed
        layer={layer}
        renderItem={renderItem}
        omitted={draft?.layerId === layer.id ? draft.omitted : undefined}
      />
      {draft?.layerId === layer.id && draft.stroke && positioned(draft.stroke, renderItem)}
    </Fragment>
  ));
  if (renderItem) return content;
  // One viewport transform keeps a pan or zoom from rewriting every stroke's layout.
  const { left, top, right, bottom } = visibleRectangle(view);
  return (
    <svg
      aria-hidden="true"
      className="size-full"
      viewBox={`${left} ${top} ${right - left} ${bottom - top}`}
      preserveAspectRatio="none"
    >
      {content}
    </svg>
  );
}
