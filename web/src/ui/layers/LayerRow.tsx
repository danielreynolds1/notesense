import type { LayerRowData } from "../../editor/selectors";
import { Icon } from "../Icon";

type LayerRowProps = {
  layer: LayerRowData;
  onSelect: (id: string) => void;
  onToggle: (id: string) => void;
};

export function LayerRow({ layer, onSelect, onToggle }: LayerRowProps) {
  const visibilityLabel = `${layer.visible ? "Hide" : "Show"} ${layer.name}`;
  return (
    <li className="layer-row" data-selected={layer.selected} data-visible={layer.visible}>
      <button
        type="button"
        className="select-layer"
        aria-pressed={layer.selected}
        aria-label={layer.name}
        aria-describedby={layer.visible ? undefined : `hidden-${layer.id}`}
        onClick={() => onSelect(layer.id)}
      >
        <span className="layer-thumbnail transparent" aria-hidden="true" />
        <span>
          {layer.name}
          {!layer.visible && <small id={`hidden-${layer.id}`}>Hidden</small>}
        </span>
      </button>
      <button
        type="button"
        className="icon-button"
        title={visibilityLabel}
        aria-label={visibilityLabel}
        onClick={() => onToggle(layer.id)}
      >
        <Icon name={layer.visible ? "eye" : "eyeOff"} />
      </button>
    </li>
  );
}
