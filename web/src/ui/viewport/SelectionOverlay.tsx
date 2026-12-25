import { union, type Bounds } from "../../model/geometry";
import type { NoteItem } from "../../model/page";
import type { Enclosure } from "../../model/selection";
import { project, type Viewport } from "../../model/viewport";

function screenBox(view: Viewport, box: Bounds) {
  const { x, y } = project(view, { x: box.left, y: box.top });
  return {
    x,
    y,
    width: (box.right - box.left) * view.zoom,
    height: (box.bottom - box.top) * view.zoom,
  };
}

function Trace({ outline, view }: { outline: Enclosure; view: Viewport }) {
  return (
    <g
      data-enclosure={outline.kind}
      className="fill-accent/10 stroke-accent"
      strokeDasharray="5 3"
      strokeWidth={1.5}
    >
      {outline.kind === "rectangle" ? (
        <rect {...screenBox(view, outline.bounds)} />
      ) : (
        <polygon
          fillRule="evenodd"
          points={outline.points
            .map((point) => {
              const { x, y } = project(view, point);
              return x + "," + y;
            })
            .join(" ")}
        />
      )}
    </g>
  );
}

function Highlight({ item, view }: { item: NoteItem; view: Viewport }) {
  const box = screenBox(view, item.bounds);
  if (item.kind === "text")
    return (
      <rect
        {...box}
        data-selected-id={item.id}
        className="fill-accent/10 stroke-accent"
        strokeDasharray="3 2"
      />
    );
  const width = item.brush.width * view.zoom + 6;
  const points = item.points.map((point) => project(view, point));
  const first = points[0];
  if (points.length === 1 && first)
    return (
      <circle
        data-selected-id={item.id}
        cx={first.x}
        cy={first.y}
        r={width / 2}
        className="fill-accent/30 stroke-accent"
      />
    );
  return (
    <polyline
      data-selected-id={item.id}
      points={points.map((p) => p.x + "," + p.y).join(" ")}
      strokeWidth={width}
      strokeLinecap="round"
      strokeLinejoin="round"
      className="fill-none stroke-accent/30"
    />
  );
}

type Props = {
  items: readonly NoteItem[];
  view: Viewport;
  outline: Enclosure | null;
};

export function SelectionOverlay({ items, view, outline }: Props) {
  const bounds = union(items.map((item) => item.bounds));
  if (!bounds && !outline) return null;
  const box = bounds && screenBox(view, bounds);
  return (
    <div className="pointer-events-none absolute inset-0">
      <svg aria-hidden="true" className="size-full">
        {outline && <Trace outline={outline} view={view} />}
        {items.map((item) => (
          <Highlight key={item.id} item={item} view={view} />
        ))}
        {box && (
          <rect
            data-selection-outline=""
            x={box.x - 5}
            y={box.y - 5}
            width={box.width + 10}
            height={box.height + 10}
            rx={4}
            strokeWidth={1.5}
            className="fill-none stroke-accent"
          />
        )}
      </svg>
    </div>
  );
}
