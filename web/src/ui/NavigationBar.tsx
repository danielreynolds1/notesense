import type { navigationReadout } from "../editor/selectors";
import type { Tools } from "../editor/tools";
import type { ZoomDirection } from "../model/viewport";
import { ActionButton } from "./ActionButton";
import { Icon } from "./Icon";

type NavigationBarProps = {
  tools: Tools;
  readout: ReturnType<typeof navigationReadout>;
  onZoom: (direction: ZoomDirection) => void;
  onFit: () => void;
  onReset: () => void;
};

const inkInstructions = {
  pen: "Draw with Pen.",
  highlighter: "Draw with Highlighter.",
  eraser: "Eraser removes whole strokes. Tap the top stroke or drag across several.",
};

export function NavigationBar({ tools, readout, onZoom, onFit, onReset }: NavigationBarProps) {
  return (
    <nav
      aria-label="Page navigation"
      className="flex min-h-14 items-center gap-4 border-t border-line py-2 pr-4 pl-6 whitespace-nowrap tabular-nums [grid-area:nav] compact-nav:gap-2.5 compact-nav:px-3 icon-nav:gap-1.5 icon-nav:px-2.5 icon-nav:[&_button]:size-10 icon-nav:[&_button]:px-0"
    >
      <div
        className="flex items-center gap-2 text-xs text-balance whitespace-normal text-muted compact-nav:hidden"
        id="canvas-help"
      >
        <Icon name="hand" />
        {tools.selected === "pan" ? (
          <span>Drag or use the arrow keys to pan</span>
        ) : tools.selected === "select" ? (
          <span>
            Choose an item or drag around whole items. Hold Space and drag or use the middle mouse
            button to pan.
          </span>
        ) : tools.selected === "text" ? (
          <span>
            Tap to add or edit text. Hold Space and drag or use the middle mouse button to pan.
            Escape finishes editing.
          </span>
        ) : (
          <span>
            <span className="sr-only">
              {inkInstructions[tools.selected]}{" "}
              {tools.drawWithTouch ? "Draw with touch is on." : "Draw with touch is off."}{" "}
            </span>
            Hold Space and drag or use the middle mouse button to pan.
            <span className="sr-only">Use the arrow keys to pan. Escape cancels an edit.</span>
          </span>
        )}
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
