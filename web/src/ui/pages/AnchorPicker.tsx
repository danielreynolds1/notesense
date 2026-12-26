import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import type { DocumentRevision } from "../../model/background";
import { intersects, type Bounds } from "../../model/geometry";
import { regions } from "../../model/placement";
import { project, visibleRectangle, type Viewport } from "../../model/viewport";
import { ActionButton } from "../ActionButton";

type Props = {
  revision: DocumentRevision;
  view: Viewport;
  accept: (key: string) => void;
  dismiss: (restore: boolean) => void;
};

function area(bounds: Bounds) {
  return (bounds.right - bounds.left) * (bounds.bottom - bounds.top);
}

// The picker is a sibling of the canvas. Neither an overlay press nor the
// named list can activate a canvas gesture or interact with source content.
export function AnchorPicker({ revision, view, accept, dismiss }: Props) {
  const [choice, choose] = useState("");
  const targets = regions(revision);
  const visible = visibleRectangle(view);
  const controls = useRef<HTMLElement>(null);
  const help = useId();
  useLayoutEffect(() => {
    controls.current?.querySelector<HTMLElement>("select,button")?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !event.defaultPrevented) {
        event.preventDefault();
        dismiss(true);
      }
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [dismiss]);
  const highlights = [...targets]
    .filter(([, bounds]) => intersects(visible, bounds))
    .sort(([, a], [, b]) => area(b) - area(a));
  return (
    <div
      className="contents"
      onBlur={(event) => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget))
          dismiss(false);
      }}
    >
      <section
        ref={controls}
        aria-label="Choose an anchor"
        className="flex min-w-0 items-center gap-2 border-b border-line bg-panel px-6 py-1 text-sm text-readout [grid-area:document] stacked:gap-1 stacked:px-2"
      >
        {targets.size ? (
          <>
            <span id={help} className="stacked:sr-only">
              Pick a highlighted region or select its name.
            </span>
            <select
              aria-label="Anchor target"
              aria-describedby={help}
              value={choice}
              onChange={(event) => choose(event.currentTarget.value)}
              className="h-9 min-w-0 flex-1 cursor-pointer truncate rounded-lg border border-line bg-white px-2 text-ink focus-visible:outline-2 focus-visible:outline-accent"
            >
              <option value="" disabled>
                Choose anchor
              </option>
              {[...targets.keys()].map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </select>
            <ActionButton variant="primary" disabled={!choice} onClick={() => accept(choice)}>
              Attach
            </ActionButton>
          </>
        ) : (
          <output className="min-w-0 flex-1 text-xs font-medium">
            No eligible anchors in this revision.
          </output>
        )}
        <ActionButton variant="text" onClick={() => dismiss(true)}>
          Cancel
        </ActionButton>
      </section>
      <div className="relative z-10 min-h-0 min-w-0 overflow-clip [grid-area:canvas]">
        <button
          type="button"
          tabIndex={-1}
          aria-label="Dismiss anchor highlights"
          className="absolute inset-0 size-full bg-ink/5"
          onClick={() => dismiss(true)}
        />
        {highlights.map(([key, bounds]) => {
          const { x, y } = project(view, { x: bounds.left, y: bounds.top });
          const edge = project(view, { x: bounds.right, y: bounds.bottom });
          const left = Math.max(x, 0),
            top = Math.max(y, 0);
          const width = Math.min(edge.x, view.size.width) - left;
          const height = Math.min(edge.y, view.size.height) - top;
          return (
            <button
              key={key}
              type="button"
              tabIndex={-1}
              aria-label={"Attach to " + key}
              title={key}
              onClick={() => accept(key)}
              className={`absolute cursor-pointer border-2 text-left hover:border-accent hover:bg-accent/20 ${choice === key ? "border-accent bg-accent/25" : "border-dashed border-selection-ink bg-selection/30"}`}
              style={{ left, top, width, height }}
            >
              <span className="pointer-events-none absolute top-0 left-0 max-w-full truncate rounded-br bg-selection-ink px-1 text-xs font-medium text-white">
                {key}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
