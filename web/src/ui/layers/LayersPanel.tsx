import { useLayoutEffect, useRef, useState } from "react";
import type { LayerAction } from "../../editor/reducer";
import type { LayerRowData } from "../../editor/selectors";
import { validateLayerName } from "../../model/layerNames";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";
import { LayerActionsMenu, type LayerCommand } from "./LayerActionsMenu";
import { LayerNameEditor } from "./LayerNameEditor";
import { LayerRow, layerStatus } from "./LayerRow";
import { useLayerDrag, type DragPreview } from "./useLayerDrag";

type Interaction =
  | DragPreview
  | { kind: "idle"; focusActionsFor?: string }
  | { kind: "menu"; id: string }
  | { kind: "rename"; id: string; draft: string };

type LayersPanelProps = {
  rows: readonly LayerRowData[];
  onAdd: () => void;
  onAction: (action: LayerAction) => void;
};

export function LayersPanel({ rows, onAdd, onAction }: LayersPanelProps) {
  const list = useRef<HTMLOListElement>(null);
  const [interaction, setInteraction] = useState<Interaction>({ kind: "idle" });
  const selected = rows.find((row) => row.selected);
  const drag = useLayerDrag(list, previewDrag, (id, placement) => {
    if (placement) onAction({ type: "layer/move", id, placement });
    close();
  });
  const preview = interaction.kind === "drag" ? interaction : null;

  function previewDrag(next: DragPreview) {
    setInteraction((current) => {
      if (
        current.kind === "drag" &&
        current.id === next.id &&
        current.placement?.targetId === next.placement?.targetId &&
        current.placement?.side === next.placement?.side
      ) {
        return current;
      }
      return next;
    });
  }

  useLayoutEffect(() => {
    if (interaction.kind !== "idle" || !interaction.focusActionsFor) return;
    const row = `[data-layer-id="${CSS.escape(interaction.focusActionsFor)}"]`;
    list.current?.querySelector<HTMLButtonElement>(`${row} [aria-haspopup="menu"]`)?.focus();
  }, [interaction]);

  function addLayer() {
    onAdd();
    list.current?.scrollTo({ top: 0 });
  }

  function close(id?: string) {
    setInteraction(id ? { kind: "idle", focusActionsFor: id } : { kind: "idle" });
  }

  function choose(layer: LayerRowData, command: LayerCommand) {
    switch (command) {
      case "rename":
        setInteraction({ kind: "rename", id: layer.id, draft: layer.name });
        return;
      case "lock":
        onAction({ type: "layer/lock", id: layer.id, locked: !layer.locked });
        break;
      case "moveUp":
      case "moveDown": {
        const placement = layer[command];
        if (placement) onAction({ type: "layer/move", id: layer.id, placement });
        break;
      }
    }
    close(layer.id);
  }

  function renderRow(layer: LayerRowData) {
    const { id } = layer;
    if (interaction.kind === "rename" && interaction.id === id) {
      const { draft } = interaction;
      const result = validateLayerName(rows, id, draft);
      return (
        <li key={id}>
          <LayerNameEditor
            draft={draft}
            error={result.valid ? undefined : result.error}
            onChange={(value) => setInteraction({ kind: "rename", id, draft: value })}
            onSave={() => {
              onAction({ type: "layer/rename", id, name: draft });
              close(id);
            }}
            onCancel={() => close(id)}
            onDismiss={() => close()}
          />
        </li>
      );
    }
    return (
      <LayerRow
        key={id}
        layer={layer}
        dragHandle={drag.handle}
        dragging={preview?.id === id}
        dropSide={preview?.placement?.targetId === id ? preview.placement.side : undefined}
        onSelect={() => onAction({ type: "layer/select", id })}
        onToggle={() => onAction({ type: "layer/toggle", id })}
      >
        <LayerActionsMenu
          layer={layer}
          open={interaction.kind === "menu" && interaction.id === id}
          onOpen={() => setInteraction({ kind: "menu", id })}
          onDismiss={() => close()}
          onClose={() => close(id)}
          onChoose={(command) => choose(layer, command)}
        />
      </LayerRow>
    );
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
        onScroll={drag.onScroll}
      >
        {rows.map(renderRow)}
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
      </ol>
      <output className="sr-only">
        {selected &&
          [`${selected.name} selected`, layerStatus(selected)].filter(Boolean).join(". ")}
      </output>
    </aside>
  );
}
