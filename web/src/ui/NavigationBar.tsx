import type { navigationReadout } from "../editor/selectors";
import type { ZoomDirection } from "../model/viewport";
import { Icon } from "./Icon";
import "./navigation.css";

type NavigationBarProps = {
  readout: ReturnType<typeof navigationReadout>;
  onZoom: (direction: ZoomDirection) => void;
  onFit: () => void;
  onReset: () => void;
};

export function NavigationBar({ readout, onZoom, onFit, onReset }: NavigationBarProps) {
  return (
    <nav aria-label="Page navigation" className="navigation">
      <div className="pan-help" id="pan-help">
        <Icon name="hand" />
        <span>Drag or use the arrow keys to pan</span>
      </div>
      <div className="position" title="View centre">
        <Icon name="centre" size={16} />
        <span>
          X <b>{readout.x}</b>
        </span>
        <span>
          Y <b>{readout.y}</b>
        </span>
      </div>
      <div className="zoom-controls">
        <button
          type="button"
          className="icon-button"
          title="Zoom out"
          aria-label="Zoom out"
          disabled={!readout.canZoomOut}
          onClick={() => onZoom("out")}
        >
          <Icon name="minus" />
        </button>
        <span className="zoom-value">{readout.percentage}%</span>
        <button
          type="button"
          className="icon-button"
          title="Zoom in"
          aria-label="Zoom in"
          disabled={!readout.canZoomIn}
          onClick={() => onZoom("in")}
        >
          <Icon name="plus" />
        </button>
      </div>
      <div className="view-actions">
        <button
          type="button"
          className="icon-button"
          title="Fit visible notes"
          aria-label="Fit visible notes"
          onClick={onFit}
        >
          <Icon name="fit" /> <span>Fit</span>
        </button>
        <button
          type="button"
          className="icon-button"
          title="Reset view"
          aria-label="Reset view"
          onClick={onReset}
        >
          <Icon name="reset" /> <span>Reset</span>
        </button>
      </div>
    </nav>
  );
}
