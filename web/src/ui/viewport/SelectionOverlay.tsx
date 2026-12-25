import { memo } from "react";
import { union, type Bounds, type Point } from "../../model/geometry";
import type { EditorState } from "../../editor/reducer";
import { Icon } from "../Icon";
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

const Highlight = memo(function Highlight({ item, view }: { item: NoteItem; view: Viewport }) {
  if (item.kind === "text")
    return (
      <rect
        {...screenBox(view, item.bounds)}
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
});

type Props = {
  items: readonly NoteItem[];
  view: Viewport;
  outline: Enclosure | null;
  preview: NonNullable<EditorState["activeEdit"]>["kind"] | undefined;
  onNudge: (operation: "move" | "resize", delta: Point) => void;
};

function Handle({
  x,
  y,
  kind,
  onNudge,
}: Point & Pick<Props, "onNudge"> & { kind: "move" | "resize" }) {
  const move = kind === "move";
  return (
    <button
      type="button"
      aria-label={move ? "Move selection" : "Resize text box"}
      title={move ? "Drag or use arrow keys to move" : "Drag or use Left and Right to resize"}
      data-transform={kind}
      className={
        "pointer-events-auto absolute flex size-9 -translate-1/2 touch-none items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-accent " +
        (move ? "cursor-move" : "cursor-ew-resize")
      }
      style={{ left: x, top: y }}
      onKeyDown={(event) => {
        const step = event.shiftKey ? 10 : 1;
        const dx = event.key === "ArrowLeft" ? -step : event.key === "ArrowRight" ? step : 0;
        const dy = event.key === "ArrowUp" ? -step : event.key === "ArrowDown" ? step : 0;
        if (!dx && !(move && dy)) return;
        event.preventDefault();
        onNudge(kind, { x: dx, y: dy });
      }}
    >
      <span className="flex size-7 items-center justify-center rounded-full border border-accent bg-white text-accent shadow-sm hover:bg-selection">
        <Icon name={move ? "move" : "width"} className="size-4" />
      </span>
    </button>
  );
}

export function SelectionOverlay({ items, view, outline, onNudge, preview }: Props) {
  const bounds = union(items.map((item) => item.bounds));
  if (!bounds && !outline) return null;
  const box = bounds && screenBox(view, bounds);
  const handles =
    box &&
    preview !== "select" &&
    box.x + box.width >= 0 &&
    box.y + box.height >= 0 &&
    box.x <= view.size.width &&
    box.y <= view.size.height;
  const centre = (value: number, extent: number) => Math.max(18, Math.min(value, extent - 18));
  return (
    <div className="pointer-events-none absolute inset-0" data-preview={preview}>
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
      {box && handles && (
        <>
          <Handle
            kind="move"
            x={centre(box.x + box.width / 2, view.size.width)}
            y={centre(box.y - 22, view.size.height)}
            onNudge={onNudge}
          />
          {items.length === 1 && items[0]?.kind === "text" && (
            <Handle
              kind="resize"
              x={centre(box.x + box.width + 6, view.size.width)}
              y={centre(box.y + box.height / 2, view.size.height)}
              onNudge={onNudge}
            />
          )}
        </>
      )}
    </div>
  );
}
