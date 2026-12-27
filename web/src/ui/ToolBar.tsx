import type { ReactNode } from "react";
import { currentBrush, type ToolAction, type Tools } from "../editor/tools";
import type { Brush } from "../model/ink";
import { ActionButton } from "./ActionButton";
import { Icon } from "./Icon";

const toolsList = [
  { tool: "pan", name: "Pan", icon: "hand" },
  { tool: "pen", name: "Pen", icon: "pen" },
  { tool: "highlighter", name: "Highlighter", icon: "highlighter" },
  { tool: "eraser", name: "Eraser", icon: "eraser" },
  { tool: "text", name: "Text", icon: "text" },
  { tool: "select", name: "Select", icon: "select" },
] as const;

const settings = {
  pen: {
    name: "Pen",
    colours: { Black: "#232333", Blue: "#2459da", Red: "#c83149", Green: "#107459" },
    widths: [1, 2, 4, 8],
  },
  highlighter: {
    name: "Highlighter",
    colours: { Yellow: "#ffda00", Pink: "#ff4295", Green: "#24d391", Blue: "#36a3ff" },
    widths: [6, 12, 16, 20],
  },
};

type OnToolAction = (action: ToolAction) => void;

const choice =
  "h-9 w-full cursor-pointer appearance-none rounded-lg border border-line bg-white pr-6 pl-8 text-sm font-medium hover:bg-panel focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent compact-tools:h-10 icon-nav:pr-5 icon-nav:pl-7 icon-nav:text-xs";
const sample = "pointer-events-none absolute left-2 size-5 icon-nav:left-1.5 icon-nav:size-4";
const chevron = "pointer-events-none absolute right-1.5 size-4 text-muted icon-nav:right-1";

function BrushSettings({ brush, onAction }: { brush: Brush; onAction: OnToolAction }) {
  const { name, colours, widths } = settings[brush.tool];
  return (
    <div className="flex items-center gap-2 border-l border-line pl-3 compact-tools:border-0 compact-tools:pl-0 icon-nav:gap-1">
      <label className="relative flex items-center">
        <svg aria-hidden="true" viewBox="0 0 20 20" className={sample}>
          <circle cx="10" cy="10" r="8" fill={brush.colour} stroke="black" strokeOpacity="0.12" />
        </svg>
        <select
          aria-label={name + " colour"}
          className={choice}
          value={brush.colour}
          onChange={(event) => onAction({ type: "tool/colour", colour: event.currentTarget.value })}
        >
          {Object.entries(colours).map(([label, colour]) => (
            <option key={colour} value={colour}>
              {label}
            </option>
          ))}
        </select>
        <Icon name="chevron" className={chevron} />
      </label>
      <label className="relative flex items-center">
        <svg aria-hidden="true" viewBox="0 0 24 24" className={sample}>
          <circle cx="12" cy="12" r={brush.width / 2} fill="currentColor" />
        </svg>
        <select
          aria-label={name + " width"}
          className={choice}
          value={brush.width}
          onChange={(event) =>
            onAction({ type: "tool/width", width: Number(event.currentTarget.value) })
          }
        >
          {widths.map((width) => (
            <option key={width} value={width}>
              {width} {width === 1 ? "unit" : "units"}
            </option>
          ))}
        </select>
        <Icon name="chevron" className={chevron} />
      </label>
    </div>
  );
}

export function ToolBar({
  tools,
  onAction,
  children,
  history,
  readOnly = false,
}: {
  tools: Tools;
  onAction: OnToolAction;
  children?: ReactNode;
  history: ReactNode;
  readOnly?: boolean;
}) {
  const brush = currentBrush(tools);
  return (
    <fieldset
      aria-label="Page tools"
      className="page-tools grid min-w-0 items-center gap-x-3 gap-y-1 border-b border-line px-4 py-2 [grid-area:tools] compact-nav:px-3 icon-nav:gap-x-1 icon-nav:px-2 icon-nav:py-1.5"
    >
      <div className="flex min-w-0 gap-1 [grid-area:modes] compact-nav:[&_button]:grow">
        {toolsList.map(({ tool, name, icon }) => (
          <ActionButton
            key={tool}
            disabled={readOnly && tool !== "pan"}
            label={name}
            variant="tool"
            aria-pressed={tools.selected === tool}
            onClick={() => onAction({ type: "tool/select", tool })}
          >
            <Icon name={icon} />
            <span className="compact-nav:text-xs icon-nav:hidden">{name}</span>
          </ActionButton>
        ))}
      </div>
      <div className="@container flex min-w-0 items-center [grid-area:options]">
        {children ??
          (brush ? (
            <BrushSettings brush={brush} onAction={onAction} />
          ) : (
            <span className="pl-2 text-xs text-muted">
              {tools.selected === "text"
                ? "Tap to add or edit text"
                : tools.selected === "eraser"
                  ? "Erase whole strokes"
                  : "Drag to pan"}
            </span>
          ))}
      </div>
      <label
        title="Draw with touch"
        className="relative ml-auto flex min-h-9 cursor-pointer items-center gap-2 text-sm font-medium text-readout [grid-area:touch] compact-nav:min-h-10 compact-nav:flex-col compact-nav:justify-center compact-nav:gap-0.5 compact-nav:text-xs"
      >
        <span className="icon-nav:sr-only">Draw with touch</span>
        <span aria-hidden="true" className="hidden icon-nav:inline">
          Touch
        </span>
        <input
          type="checkbox"
          role="switch"
          aria-checked={tools.drawWithTouch}
          checked={tools.drawWithTouch}
          onChange={(event) =>
            onAction({ type: "tool/touch", enabled: event.currentTarget.checked })
          }
          className="peer absolute inset-0 size-full cursor-pointer opacity-0 forced-colors:static forced-colors:size-5 forced-colors:opacity-100"
        />
        <span
          aria-hidden="true"
          className="h-5 w-9 shrink-0 rounded-full bg-muted p-0.5 peer-checked:bg-accent peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-accent after:block after:size-4 after:rounded-full after:bg-white peer-checked:after:translate-x-4 forced-colors:hidden"
        />
      </label>
      {history}
    </fieldset>
  );
}
