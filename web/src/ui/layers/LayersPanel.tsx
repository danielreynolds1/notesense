import { useRef } from "react";
import type { LayerRowData } from "../../editor/selectors";
import { Icon } from "../Icon";
import { LayerRow } from "./LayerRow";
import "./layers.css";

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
    <aside className="layers" aria-label="Layers">
      <div className="layers-heading">
        <h2>
          <Icon name="layers" size={19} /> Layers
        </h2>
        <button type="button" className="add-layer" onClick={addLayer}>
          <Icon name="plus" size={16} /> Add layer
        </button>
      </div>
      <ol className="layer-list" ref={list}>
        {rows.map((layer) => (
          <LayerRow key={layer.id} layer={layer} onSelect={onSelect} onToggle={onToggle} />
        ))}
        <li className="layer-row background-row">
          <span className="layer-thumbnail" aria-hidden="true" />
          <span>
            Background<small>Read-only</small>
          </span>
          <Icon name="lock" size={16} />
        </li>
      </ol>
      <output className="sr-only">
        {activeName ? `${activeName} selected` : "Selected layer is hidden"}
      </output>
    </aside>
  );
}
