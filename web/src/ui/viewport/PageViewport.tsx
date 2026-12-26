import type { DocumentRevision } from "../../model/background";
import { DocumentSurface } from "./DocumentSurface";
import { projectItem, projectLayer, type ProjectedLayer } from "../../editor/selectors";
import { selectedItems } from "../../editor/selection";
import type { Point } from "../../model/geometry";
import { createStroke } from "../../model/ink";
import { translateItem } from "../../model/placement";
import { newId } from "../newId";
import { transformPath } from "./transformPath";
import type { EditingSurface } from "../text/useTextSession";
import { LayerStack, type RenderItem } from "./LayerStack";
import { SelectionOverlay } from "./SelectionOverlay";
import { useViewportInput, type ViewportInput } from "./useViewportInput";

type PageViewportProps = ViewportInput & {
  revision?: DocumentRevision | undefined;
  layers: readonly ProjectedLayer[];
  renderItem?: RenderItem | undefined;
  editing?: EditingSurface | null;
};

function cursorStyle({ tools, target }: ViewportInput) {
  if (tools.selected === "pan") return "cursor-grab active:cursor-grabbing";
  if (!target) return "cursor-not-allowed";
  if (tools.selected === "text") return "cursor-text";
  if (tools.selected === "select") return "cursor-default";
  return tools.selected === "eraser" ? "cursor-eraser" : "cursor-crosshair";
}

// Mouse input uses the native cursor. Show the same footprint at the finger or stylus tip.
function EraserCursor({ x, y }: Point) {
  return (
    <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full">
      <image href="/eraser.svg" x={x - 10} y={y - 10} width="20" height="20" />
    </svg>
  );
}

export function PageViewport({
  layers,
  renderItem,
  editing = null,
  revision,
  ...props
}: PageViewportProps) {
  const { preview, ...input } = useViewportInput(props);
  const { activeEdit, view, target } = props;
  const edit = preview?.edit;
  const selecting = edit?.type === "selection/set" ? edit : null;
  const selection =
    selecting && props.target
      ? { layerId: props.target.id, ids: selecting.ids }
      : (props.selection ?? null);
  let items = selectedItems(target, selection);
  let projected = layers;
  if (target && (edit?.type === "selection/move" || edit?.type === "selection/resize")) {
    items =
      edit.type === "selection/move"
        ? items.map((item) => translateItem(item, edit.delta))
        : [edit.box];
    const replacements = new Map(items.map((item) => [item.id, item]));
    projected = layers.map((layer) =>
      layer.id === target.id ? projectLayer(view, target, undefined, replacements) : layer,
    );
  }
  function nudge(operation: "move" | "resize", delta: Point) {
    if (!target || activeEdit || !items.length) return;
    const box = operation === "resize" && items[0]?.kind === "text" ? items[0] : null;
    const id = newId();
    const path = transformPath({ x: 0, y: 0 }, 1, box);
    path.add(delta);
    props.onInput({ type: "selection/start", id, operation, layerId: target.id });
    props.onInput(path.snapshot(id));
  }
  let draft = null;
  if (edit?.type === "ink/draw" && activeEdit?.brush) {
    const stroke = createStroke(edit.id, activeEdit.brush, edit.points);
    draft = { layerId: activeEdit.layerId, stroke: projectItem(view, stroke) };
  } else if (edit?.type === "ink/erase" && activeEdit) {
    draft = { layerId: activeEdit.layerId, omitted: edit.ids };
  }
  const cursor = preview?.cursor ? "cursor-none" : cursorStyle(props);
  return (
    <div
      {...input}
      role="application"
      tabIndex={0}
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Space Escape Delete Enter"
      aria-label="Page canvas"
      aria-describedby={
        props.tools.selected !== "pan" && !props.target ? "layer-status canvas-help" : "canvas-help"
      }
      className={`relative min-h-0 min-w-0 touch-none overflow-clip bg-white select-none [grid-area:canvas] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${cursor}`}
    >
      {revision && <DocumentSurface revision={revision} view={view} />}
      <LayerStack
        view={view}
        layers={projected}
        renderItem={renderItem}
        draft={draft}
        editing={editing}
      />
      <SelectionOverlay
        view={view}
        items={items}
        onNudge={nudge}
        preview={activeEdit?.kind}
        outline={selecting?.outline ?? null}
      />
      {preview?.cursor && <EraserCursor {...preview.cursor} />}
    </div>
  );
}
