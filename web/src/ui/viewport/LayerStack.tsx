import { Fragment, memo, type ReactNode } from "react";
import type { ProjectedItem, ProjectedLayer } from "../../editor/selectors";
import type { Stroke } from "../../model/ink";
import type { NoteItem } from "../../model/page";
import { TextContent } from "../text/TextContent";
import type { EditingSurface } from "../text/useTextSession";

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

function positioned({ item, position, size }: ProjectedItem, renderItem?: RenderItem) {
  return (
    <div
      key={item.id}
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
  );
}

function editingBox({ session, position, mount, zoom }: EditingSurface) {
  return (
    <div
      key={session.id}
      ref={mount}
      data-text-editor={session.itemId}
      className="absolute origin-top-left cursor-text rounded-xs outline-2 outline-offset-4 outline-accent select-text"
      style={{
        left: position.x,
        top: position.y,
        width: session.width,
        transform: "scale(" + zoom + ")",
      }}
    />
  );
}

const Committed = memo(function Committed({
  layer,
  renderItem,
  editing,
  omitted,
}: {
  layer: ProjectedLayer;
  renderItem: RenderItem | undefined;
  omitted: ReadonlySet<string> | undefined;
  editing: EditingSurface | null;
}) {
  return layer.items.map((entry) =>
    editing && entry.item.id === editing.session.itemId
      ? editingBox(editing)
      : omitted?.has(entry.item.id)
        ? null
        : positioned(entry, renderItem),
  );
});

type LayerStackProps = {
  layers: readonly ProjectedLayer[];
  renderItem: RenderItem | undefined;
  draft: { layerId: string; stroke?: ProjectedItem; omitted?: ReadonlySet<string> } | null;
  editing?: EditingSurface | null;
};

export function LayerStack({ layers, renderItem, draft, editing }: LayerStackProps) {
  return layers.map((layer) => (
    <Fragment key={layer.id}>
      <Committed
        layer={layer}
        renderItem={renderItem}
        omitted={draft?.layerId === layer.id ? draft.omitted : undefined}
        editing={editing?.session.layerId === layer.id ? editing : null}
      />
      {editing?.session.layerId === layer.id && !editing.session.original && editingBox(editing)}
      {draft?.layerId === layer.id && draft.stroke && positioned(draft.stroke, renderItem)}
    </Fragment>
  ));
}
