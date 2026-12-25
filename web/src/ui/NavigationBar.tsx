import type { navigationReadout } from "../editor/selectors";
import type { ZoomDirection } from "../model/viewport";
import { ActionButton } from "./ActionButton";
import { Icon } from "./Icon";

type NavigationBarProps = {
  readout: ReturnType<typeof navigationReadout>;
  onZoom: (direction: ZoomDirection) => void;
  onFit: () => void;
  onReset: () => void;
};

export function NavigationBar({ readout, onZoom, onFit, onReset }: NavigationBarProps) {
  return (
    <nav
      aria-label="Page navigation"
      className="flex min-h-14 items-center gap-4 border-t border-line py-2 pr-4 pl-6 whitespace-nowrap tabular-nums [grid-area:nav] compact-nav:gap-2.5 compact-nav:px-3 icon-nav:gap-1.5 icon-nav:px-2.5 icon-nav:[&_button]:size-10 icon-nav:[&_button]:px-0"
    >
      <div
        className="flex items-center gap-2 text-xs text-balance whitespace-normal text-muted compact-nav:hidden"
        id="pan-help"
      >
        <Icon name="hand" />
        <span>Drag or use the arrow keys to pan</span>
      </div>
      <div
        className="ml-auto flex items-center gap-3 text-muted compact-nav:mr-auto compact-nav:ml-0 icon-nav:flex-col icon-nav:items-start icon-nav:gap-0.5 icon-nav:text-xs"
        title="View centre"
      >
        <Icon name="centre" className="size-4 icon-nav:hidden" />
        <span>
          X <b className="ml-0.5 font-medium text-readout">{readout.x}</b>
        </span>
        <span>
          Y <b className="ml-0.5 font-medium text-readout">{readout.y}</b>
        </span>
      </div>
      <div className="flex items-center rounded-lg border border-line">
        <ActionButton
          variant="icon"
          label="Zoom out"
          disabled={!readout.canZoomOut}
          onClick={() => onZoom("out")}
        >
          <Icon name="minus" />
        </ActionButton>
        <span className="min-w-13 text-center font-semibold">{readout.percentage}%</span>
        <ActionButton
          variant="icon"
          label="Zoom in"
          disabled={!readout.canZoomIn}
          onClick={() => onZoom("in")}
        >
          <Icon name="plus" />
        </ActionButton>
      </div>
      <div className="flex items-center gap-1 icon-nav:gap-0">
        <ActionButton variant="text" label="Fit visible notes" onClick={onFit}>
          <Icon name="fit" /> <span className="icon-nav:hidden">Fit</span>
        </ActionButton>
        <ActionButton variant="text" label="Reset view" onClick={onReset}>
          <Icon name="reset" /> <span className="icon-nav:hidden">Reset</span>
        </ActionButton>
      </div>
    </nav>
  );
}
