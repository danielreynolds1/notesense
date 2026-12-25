import { Fragment, memo, useMemo, type ReactNode } from "react";
import type { ProjectedItem, ProjectedLayer } from "../../editor/selectors";
import type { Stroke } from "../../model/ink";
import { TextContent } from "../text/TextContent";
import type { EditingSurface } from "../text/useTextSession";
import type { NoteItem } from "../../model/page";
import { visibleRectangle, type Viewport } from "../../model/viewport";

export type RenderItem = (item: NoteItem) => ReactNode;

const Ink = memo(function Ink({ item }: { item: Stroke }) {
  const { brush, points } = item;
  if (points.length === 1) {
    return (
      <circle
        className="pointer-events-auto"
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
      className="pointer-events-auto"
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

function editingBox({ session, position, mount, zoom }: EditingSurface) {
  return (
    <div
      key={session.id}
      ref={mount}
      data-text-editor={session.itemId}
      className="absolute min-w-min origin-top-left cursor-text rounded-xs outline-2 outline-offset-4 outline-accent select-text"
      style={{
        left: position.x,
        top: position.y,
        width: session.width,
        transform: "scale(" + zoom + ")",
      }}
    />
  );
}

type LayerStackProps = {
  view: Viewport;
  layers: readonly ProjectedLayer[];
  renderItem: RenderItem | undefined;
  draft: { layerId: string; stroke?: ProjectedItem; omitted?: ReadonlySet<string> } | null;
  editing?: EditingSurface | null;
};

type Run = { kind: "ink"; strokes: Stroke[] } | { kind: "box"; entry: ProjectedItem };

function groupItems(layer: ProjectedLayer) {
  const runs: Run[] = [];
  for (const entry of layer.items) {
    if (entry.item.kind === "text") runs.push({ kind: "box", entry });
    else {
      const previous = runs.at(-1);
      if (previous?.kind === "ink") previous.strokes.push(entry.item);
      else runs.push({ kind: "ink", strokes: [entry.item] });
    }
  }
  return { id: layer.id, runs };
}

const InkRun = memo(function InkRun({
  strokes,
  omitted,
}: {
  strokes: readonly Stroke[];
  omitted: ReadonlySet<string> | undefined;
}) {
  return strokes.map((item) => (omitted?.has(item.id) ? null : <Ink key={item.id} item={item} />));
});

function positioned({ item, position, size }: ProjectedItem, renderItem?: RenderItem) {
  return (
    <div
      key={item.id}
      className="absolute"
      style={{ left: position.x, top: position.y, width: size.width, height: size.height }}
    >
      {renderItem
        ? renderItem(item)
        : item.kind === "text" && (
            <TextContent box={item} zoom={size.width / (item.bounds.right - item.bounds.left)} />
          )}
    </div>
  );
}

export function LayerStack({ view, layers, renderItem, draft, editing }: LayerStackProps) {
  const runs = useMemo(() => (renderItem ? [] : layers.map(groupItems)), [layers, renderItem]);
  if (renderItem) {
    return layers.map((layer) => {
      const preview = draft?.layerId === layer.id ? draft : null;
      return (
        <Fragment key={layer.id}>
          {layer.items.map((entry) =>
            preview?.omitted?.has(entry.item.id) ? null : positioned(entry, renderItem),
          )}
          {preview?.stroke && positioned(preview.stroke, renderItem)}
        </Fragment>
      );
    });
  }

  // Consecutive strokes share the view transform across layer boundaries.
  // Flush the current SVG before each HTML box, including the active editor.
  const { left, top, right, bottom } = visibleRectangle(view);
  const content: ReactNode[] = [];
  let ink: ReactNode[] = [];
  let sheet = 0;
  function flushInk() {
    if (!ink.length) return;
    content.push(
      <svg
        key={"ink-" + sheet++}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 size-full"
        viewBox={[left, top, right - left, bottom - top].join(" ")}
        preserveAspectRatio="none"
      >
        {ink}
      </svg>,
    );
    ink = [];
  }
  for (const layer of runs) {
    const editor = editing?.session.layerId === layer.id ? editing : null;
    const preview = draft?.layerId === layer.id ? draft : null;
    for (const [index, run] of layer.runs.entries()) {
      if (run.kind === "ink") {
        ink.push(
          <InkRun key={layer.id + ":" + index} strokes={run.strokes} omitted={preview?.omitted} />,
        );
      } else {
        flushInk();
        content.push(
          editor?.session.itemId === run.entry.item.id ? editingBox(editor) : positioned(run.entry),
        );
      }
    }
    if (editor && !editor.session.original) {
      flushInk();
      content.push(editingBox(editor));
    }
    if (preview?.stroke?.item.kind === "stroke")
      ink.push(<Ink key={preview.stroke.item.id} item={preview.stroke.item} />);
  }
  flushInk();
  return content;
}
