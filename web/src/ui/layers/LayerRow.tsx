import { useId, type ReactNode } from "react";
import type { LayerRowData } from "../../editor/selectors";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";

type LayerRowProps = {
  layer: LayerRowData;
  onSelect: () => void;
  onToggle: () => void;
  children: ReactNode;
};

export function layerStatus(layer: LayerRowData) {
  return [!layer.visible && "Hidden", layer.locked && "Locked"].filter(Boolean).join(", ");
}

export function LayerRow({ layer, onSelect, onToggle, children }: LayerRowProps) {
  const statusId = useId();
  const status = layerStatus(layer);
  const visibilityLabel = `${layer.visible ? "Hide" : "Show"} ${layer.name}`;
  return (
    <li
      className="group flex min-h-16 items-center gap-1 rounded-xl border border-transparent pr-1.5 pl-2.5 has-[[aria-pressed=false]:hover]:bg-row-hover data-[selected=true]:border-selection-line data-[selected=true]:bg-selection data-[visible=false]:text-muted data-[selected=true]:data-[visible=true]:text-selection-ink stacked:min-h-14"
      data-layer-id={layer.id}
      data-selected={layer.selected}
      data-visible={layer.visible}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 self-stretch rounded-md text-left font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
        aria-pressed={layer.selected}
        aria-label={layer.name}
        aria-describedby={status ? statusId : undefined}
        onClick={onSelect}
      >
        <span
          className="h-8 w-10 shrink-0 rounded-md border border-thumbnail-line bg-checkerboard bg-size-[--spacing(2.5)_--spacing(2.5)] group-data-[selected=true]:border-thumbnail-selected"
          aria-hidden="true"
        />
        <span className="min-w-0">
          <span className="block truncate" title={layer.name}>
            {layer.name}
          </span>
          {status && (
            <small className="mt-0.5 block text-xs font-normal text-muted" id={statusId}>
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
