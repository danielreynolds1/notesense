import { projectItem, type ProjectedLayer } from "../../editor/selectors";
import { createStroke } from "../../model/ink";
import type { EditingSurface } from "../text/useTextSession";
import { LayerStack, type RenderItem } from "./LayerStack";
import { useViewportInput, type ViewportInput } from "./useViewportInput";

type PageViewportProps = ViewportInput & {
  layers: readonly ProjectedLayer[];
  renderItem?: RenderItem | undefined;
  editing?: EditingSurface | null;
};

export function PageViewport({ layers, renderItem, editing = null, ...props }: PageViewportProps) {
  const { preview, ...input } = useViewportInput(props);
  const { activeEdit, view } = props;
  const draft =
    activeEdit?.brush && preview?.id === activeEdit.id
      ? {
          layerId: activeEdit.layerId,
          stroke: projectItem(view, createStroke(activeEdit.id, activeEdit.brush, preview.points)),
        }
      : null;
  const cursor =
    props.tools.selected === "pan"
      ? "cursor-grab active:cursor-grabbing"
      : props.target
        ? props.tools.selected === "text"
          ? "cursor-text"
          : "cursor-crosshair"
        : "cursor-not-allowed";
  return (
    <div
      {...input}
      role="application"
      tabIndex={0}
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Space Escape"
      aria-label="Page canvas"
      aria-describedby={
        props.tools.selected !== "pan" && !props.target ? "layer-status canvas-help" : "canvas-help"
      }
      className={`relative min-h-0 min-w-0 touch-none overflow-clip bg-white select-none [grid-area:canvas] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent ${cursor}`}
    >
      <LayerStack layers={layers} renderItem={renderItem} draft={draft} editing={editing} />
    </div>
  );
}
