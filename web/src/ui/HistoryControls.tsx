import { useId } from "react";
import { Icon } from "./Icon";
import type { usePageHistory } from "./usePageHistory";

type Props = ReturnType<typeof usePageHistory>["controls"];

export function HistoryControls({ steps, inspected, inspect, replay, busy, local }: Props) {
  const id = useId();
  const reason = !local && inspected && steps[inspected]?.blocked;
  return (
    <div
      data-history=""
      className="relative flex items-center justify-self-end rounded-lg border border-line bg-white [grid-area:history]"
    >
      <span className="px-2 text-xs font-medium text-muted icon-nav:px-1">
        {local ? "Text" : "Page"}
      </span>
      {(["undo", "redo"] as const).map((direction) => {
        const step = local ? undefined : steps[direction];
        const disabled = busy || (local ? !local[direction] : !step);
        const name = direction === "undo" ? "Undo" : "Redo";
        const description = local
          ? "Text · " + (local[direction] ? "Edit text" : "Nothing to " + direction)
          : (step?.blocked ??
            (step ? "Page · " + step.entry.label : "Nothing to " + direction + " on this page"));
        return (
          <button
            key={direction}
            type="button"
            aria-label={name}
            title={name + " · " + description}
            aria-describedby={id + direction}
            aria-keyshortcuts={
              direction === "undo" ? "Control+z Meta+z" : "Control+Shift+z Meta+Shift+z Control+y"
            }
            disabled={disabled}
            aria-disabled={!!step?.blocked || disabled}
            onFocus={() => inspect(direction)}
            onMouseEnter={() => inspect(direction)}
            onMouseLeave={(event) => {
              if (document.activeElement !== event.currentTarget) inspect(null);
            }}
            onBlur={() => inspect(null)}
            onClick={() => replay(direction)}
            className="relative inline-flex size-9 cursor-pointer items-center justify-center rounded-lg focus-visible:outline-2 focus-visible:outline-accent enabled:hover:bg-control-hover disabled:cursor-default disabled:text-disabled"
          >
            <Icon name={direction} />
            <span id={id + direction} className="sr-only">
              {description}
            </span>
            {step?.blocked && (
              <Icon
                name="lock"
                className="absolute right-0 bottom-0 size-3.5 rounded-sm bg-white text-selection-ink"
              />
            )}
          </button>
        );
      })}
      <div
        aria-live="polite"
        className="absolute top-full right-0 z-10 mt-2 w-60 rounded-lg border border-selection-line bg-selection p-2.5 text-xs wrap-anywhere text-selection-ink shadow-sm empty:sr-only"
      >
        {reason}
      </div>
    </div>
  );
}
