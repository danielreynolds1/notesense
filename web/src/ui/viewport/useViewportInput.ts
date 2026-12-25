import { useEffect, useRef, type KeyboardEvent, type PointerEvent } from "react";
import type { EditorAction } from "../../editor/reducer";
import type { Point, Size } from "../../model/geometry";
import type { Viewport } from "../../model/viewport";

type Drag = {
  pointerId: number;
  origin: Point;
  start: Viewport;
};

// Arrow keys move the view, so the page travels in the opposite direction.
const arrowDisplacements = new Map<string, Point>([
  ["ArrowUp", { x: 0, y: 64 }],
  ["ArrowDown", { x: 0, y: -64 }],
  ["ArrowLeft", { x: 64, y: 0 }],
  ["ArrowRight", { x: -64, y: 0 }],
]);

export type OnViewportInput = (
  action: Extract<EditorAction, { type: "view/resize" | "view/pan" }>,
) => void;

export function useViewportInput(view: Viewport, onInput: OnViewportInput) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const surface = ref.current;
    if (!surface) return;
    let previous: Size | undefined;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const { width, height } = entry.contentRect;
      if (width === previous?.width && height === previous.height) return;
      previous = { width, height };
      onInput({ type: "view/resize", size: previous });
    });
    observer.observe(surface);
    return () => observer.disconnect();
  }, [onInput]);

  const drag = useRef<Drag | null>(null);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    event.currentTarget.focus({ preventScroll: true });
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = {
      pointerId: event.pointerId,
      origin: { x: event.clientX, y: event.clientY },
      start: view,
    };
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    onInput({
      type: "view/pan",
      start: active.start,
      displacement: {
        x: event.clientX - active.origin.x,
        y: event.clientY - active.origin.y,
      },
    });
  }

  function endDrag(event: PointerEvent<HTMLDivElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    if (event.type === "pointerup") moveDrag(event);
    drag.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (
      drag.current ||
      event.target !== event.currentTarget ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey
    )
      return;
    const displacement = arrowDisplacements.get(event.key);
    if (!displacement) return;
    event.preventDefault();
    onInput({ type: "view/pan", displacement });
  }

  return {
    ref,
    onPointerDown: startDrag,
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
    onKeyDown,
  };
}
