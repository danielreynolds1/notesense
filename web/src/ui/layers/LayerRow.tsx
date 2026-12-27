import { useId, type ReactNode } from "react";
import type { LayerRowData } from "../../editor/selectors";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";
import type { useLayerDrag } from "./useLayerDrag";

type LayerRowProps = {
  layer: LayerRowData;
  dragHandle: ReturnType<typeof useLayerDrag>["handle"];
  dragging: boolean;
  dropSide: "above" | "below" | undefined;
  onSelect: () => void;
  onToggle: () => void;
  children: ReactNode;
};

export function layerStatus(layer: LayerRowData) {
  const by = layer.by;
  return [
    by?.author.name,
    by && (by.audience === "shared" ? "Shared" : "Only me"),
    by && !by.mine && "Read-only",
    !layer.visible && "Hidden",
    layer.locked && "Locked",
  ]
    .filter(Boolean)
    .join(", ");
}

export function BackgroundRow() {
  return (
    <li className="flex min-h-16 items-center gap-2 rounded-xl border border-transparent pr-4 pl-8 stacked:min-h-14">
      <span
        className="h-7 w-8 shrink-0 rounded-md border border-thumbnail-line bg-white"
        aria-hidden="true"
      />
      <span>
        Background
        <small className="mt-0.5 block text-xs font-normal text-muted">Read-only</small>
      </span>
      <Icon name="lock" className="ml-auto size-4 text-muted" />
    </li>
  );
}

export function LayerRow({
  layer,
  dragHandle,
  dragging,
  dropSide,
  onSelect,
  onToggle,
  children,
}: LayerRowProps) {
  const statusId = useId();
  const status = layerStatus(layer);
  const label = layer.name + (layer.by ? " · " + status : "");
  const visibilityLabel = (layer.visible ? "Hide " : "Show ") + label;
  return (
    <li
      className="group relative flex min-h-16 items-center gap-1 rounded-xl border border-transparent px-1 has-[[aria-pressed=false]:hover]:bg-row-hover data-[dragging=true]:opacity-60 data-[selected=true]:border-selection-line data-[selected=true]:bg-selection data-[visible=false]:text-muted data-[selected=true]:data-[visible=true]:text-selection-ink stacked:min-h-14"
      data-layer-id={layer.id}
      data-dragging={dragging}
      data-selected={layer.selected}
      data-visible={layer.visible}
    >
      {dropSide && (
        <span
          aria-hidden="true"
          data-drop-side={dropSide}
          className="pointer-events-none absolute inset-x-0 h-0.5 rounded-full bg-accent data-[drop-side=above]:-top-1 data-[drop-side=below]:-bottom-1"
        />
      )}
      <button
        {...dragHandle}
        type="button"
        value={layer.id}
        tabIndex={-1}
        disabled={!layer.moveUp && !layer.moveDown}
        title={`Drag ${layer.name} to reorder`}
        aria-label={`Drag ${label} to reorder`}
        className="flex h-10 w-6 shrink-0 cursor-grab touch-none items-center justify-center rounded-md text-muted select-none active:cursor-grabbing enabled:hover:bg-control-hover disabled:cursor-default disabled:text-disabled"
      >
        <Icon name="grip" />
      </button>
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 self-stretch rounded-md text-left font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        aria-pressed={layer.selected}
        aria-label={label}
        disabled={layer.by?.mine === false}
        aria-describedby={status && !layer.by ? statusId : undefined}
        onClick={onSelect}
      >
        <span
          className="h-7 w-8 shrink-0 rounded-md border border-thumbnail-line bg-checkerboard bg-size-[--spacing(2.5)_--spacing(2.5)] group-data-[selected=true]:border-thumbnail-selected"
          aria-hidden="true"
        />
        <span className="min-w-0">
          <span className="block truncate" title={layer.name}>
            {layer.name}
          </span>
          {status && (
            <small
              className="mt-0.5 block text-xs font-normal wrap-anywhere text-muted"
              id={statusId}
            >
              {status}
            </small>
          )}
        </span>
      </button>
      <ActionButton variant="icon" label={visibilityLabel} onClick={onToggle}>
        <Icon name={layer.visible ? "eye" : "eyeOff"} />
      </ActionButton>
      {children}
    </li>
  );
}
