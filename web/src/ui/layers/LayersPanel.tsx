import { useRef } from "react";
import type { LayerRowData } from "../../editor/selectors";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";
import { LayerRow } from "./LayerRow";

type LayersPanelProps = {
  rows: readonly LayerRowData[];
  activeName: string | undefined;
  onAdd: () => void;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
};

export function LayersPanel({ rows, activeName, onAdd, onSelect, onToggle }: LayersPanelProps) {
  const list = useRef<HTMLOListElement>(null);

  function addLayer() {
    onAdd();
    list.current?.scrollTo({ top: 0 });
  }

  return (
    <aside
      className="flex min-h-0 w-[clamp(260px,22vw,310px)] flex-col border-l border-line bg-panel [grid-area:layers] stacked:w-full stacked:border-t stacked:border-l-0"
      aria-label="Layers"
    >
      <div className="flex shrink-0 items-center justify-between px-4 pt-5 pb-4 stacked:px-3.5 stacked:pt-2.5 stacked:pb-1.5">
        <h2 className="flex items-center gap-2 text-base font-semibold tracking-tight">
          <Icon name="layers" /> Layers
        </h2>
        <ActionButton variant="primary" onClick={addLayer}>
          <Icon name="plus" className="size-4" /> Add layer
        </ActionButton>
      </div>
      <ol
        className="min-h-0 space-y-1 overflow-y-auto px-3 pt-1 pb-3 [overflow-anchor:none]"
        ref={list}
      >
        {rows.map((layer) => (
          <LayerRow key={layer.id} layer={layer} onSelect={onSelect} onToggle={onToggle} />
        ))}
        <li className="flex min-h-16 items-center gap-3 rounded-xl border border-transparent pr-4 pl-2.5 stacked:min-h-14">
          <span
            className="h-8 w-10 shrink-0 rounded-md border border-thumbnail-line bg-white"
            aria-hidden="true"
          />
          <span>
            Background
            <small className="mt-0.5 block text-xs font-normal text-muted">Read-only</small>
          </span>
          <Icon name="lock" className="ml-auto size-4 text-muted" />
        </li>
      </ol>
      <output className="sr-only">
        {activeName ? `${activeName} selected` : "Selected layer is hidden"}
      </output>
    </aside>
  );
}
