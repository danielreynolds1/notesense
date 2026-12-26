import { useId, useState, type Dispatch } from "react";
import type { EditorAction } from "../../editor/reducer";
import type { missingAnchors } from "../../editor/selectors";
import { intersects } from "../../model/geometry";
import { project, visibleRectangle, type Viewport } from "../../model/viewport";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";

export type Missing = ReturnType<typeof missingAnchors>;

function show(dialog: HTMLDialogElement | null) {
  if (!dialog) return;
  dialog.showModal();
  dialog.querySelector("button")?.focus();
  return () => dialog.close();
}

export function AnchorWarnings({
  missing,
  dispatch,
}: {
  missing: Missing;
  dispatch: Dispatch<EditorAction>;
}) {
  const [open, setOpen] = useState(false);
  const title = useId();
  const count = missing.length;
  const label = count + (count === 1 ? " unanchored note" : " unanchored notes");
  return (
    <>
      <output className="sr-only" aria-live="polite" aria-atomic="true">
        {label}
      </output>
      {count > 0 && (
        <>
          <button
            type="button"
            aria-label={label}
            title={label}
            aria-haspopup="dialog"
            aria-expanded={open}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-amber-300 bg-amber-50 px-2 font-medium text-amber-950 hover:bg-amber-100 focus-visible:outline-2 focus-visible:outline-accent"
            onClick={() => setOpen(true)}
          >
            <Icon name="warning" className="size-4" />
            {count}
            <span className="compact-tools:sr-only">unanchored</span>
          </button>
          {open && (
            <dialog
              ref={show}
              aria-labelledby={title}
              onCancel={(event) => {
                event.preventDefault();
                setOpen(false);
              }}
              className="m-auto max-h-[88dvh] w-[calc(100%-1.5rem)] max-w-md overflow-y-auto rounded-2xl border border-line bg-white p-4 text-sm text-ink shadow-xl backdrop:bg-ink/35"
            >
              <div className="mb-2 flex items-center justify-between">
                <h2 id={title} className="text-lg font-semibold">
                  {label}
                </h2>
                <ActionButton variant="icon" label="Close warnings" onClick={() => setOpen(false)}>
                  <Icon name="close" />
                </ActionButton>
              </div>
              <p className="mb-2 text-readout">
                These anchors are missing in this revision. Notes stay at the last matching position
                or their saved coordinates. Their attachments are intact.
              </p>
              <ol className="divide-y divide-line">
                {missing.map(({ layer, item }, i) => {
                  const key = item.binding!.key;
                  const description =
                    layer.name + " · " + (item.kind === "text" ? "Text" : "Stroke") + " " + (i + 1);
                  return (
                    <li
                      key={JSON.stringify([layer.id, item.id])}
                      className="flex items-center gap-2 py-2"
                    >
                      <div className="min-w-0 flex-1 wrap-anywhere">
                        <strong>{key}</strong>
                        <p className="text-xs text-muted">
                          {description}
                          {layer.locked ? " · Locked" : ""}
                        </p>
                      </div>
                      <ActionButton
                        variant="text"
                        label={"Locate " + key + ", " + description}
                        onClick={() => {
                          setOpen(false);
                          dispatch({ type: "view/locate", layerId: layer.id, itemId: item.id });
                        }}
                      >
                        Locate
                      </ActionButton>
                    </li>
                  );
                })}
              </ol>
            </dialog>
          )}
        </>
      )}
    </>
  );
}

// Decoration only. Keep the canvas interactive and exclude markers from
// clipping, Fit, attachment geometry and the stored note bounds.
export function AnchorMarkers({ missing, view }: { missing: Missing; view: Viewport }) {
  const visible = visibleRectangle(view);
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative min-h-0 min-w-0 overflow-clip select-none [grid-area:canvas]"
    >
      {missing.map(({ layer, item }) => {
        const b = item.bounds;
        if (!intersects(visible, b)) return null;
        const start = project(view, { x: b.left, y: b.top });
        const end = project(view, { x: b.right, y: b.bottom });
        const left = Math.max(0, start.x - 3),
          top = Math.max(0, start.y - 3);
        const right = Math.min(view.size.width, end.x + 3),
          bottom = Math.min(view.size.height, end.y + 3);
        return (
          <div data-missing-anchor={item.binding!.key} key={JSON.stringify([layer.id, item.id])}>
            <span
              className="absolute rounded border-2 border-dashed border-amber-700"
              style={{ left, top, width: right - left, height: bottom - top }}
            />
            <span
              className="absolute inline-flex h-5 max-w-24 items-center gap-1 rounded bg-amber-100 px-1 text-xs font-semibold text-amber-950 shadow-sm ring-1 ring-amber-700"
              style={{
                left: Math.max(2, Math.min(left, view.size.width - 98)),
                top: bottom + 32 <= view.size.height ? bottom + 9 : Math.max(2, top - 60),
              }}
            >
              <Icon name="warning" className="size-3" />
              <span className="truncate">{item.binding!.key}</span>
            </span>
          </div>
        );
      })}
    </div>
  );
}
