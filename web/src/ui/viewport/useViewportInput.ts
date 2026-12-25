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
  action: Extract<EditorAction, { type: "view/resize" | "view/pan" | "view/zoom" }>,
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
  const wheelDelta = useRef(0);
  const spaceHeld = useRef(false);

  useEffect(() => {
    const surface = ref.current;
    if (!surface) return;
    let lastWheel = 0;
    const wheel = (event: WheelEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
      const unit = event.deltaMode;
      const delta = event.deltaY;
      if (!delta) return;
      event.preventDefault();
      if (drag.current) return;

      // Accumulate small trackpad movements, but never skip levels on one notch.
      if (event.timeStamp - lastWheel > 200 || wheelDelta.current * delta < 0) {
        wheelDelta.current = 0;
      }
      lastWheel = event.timeStamp;
      wheelDelta.current += unit === WheelEvent.DOM_DELTA_PIXEL ? delta : 50 * delta;
      if (Math.abs(wheelDelta.current) < 50) return;
      wheelDelta.current = 0;
      const { left, top } = surface.getBoundingClientRect();
      onInput({
        type: "view/zoom",
        direction: delta < 0 ? "in" : "out",
        anchor: { x: event.clientX - left, y: event.clientY - top },
      });
    };
    surface.addEventListener("wheel", wheel, { passive: false });
    return () => surface.removeEventListener("wheel", wheel);
  }, [onInput]);

  function startDrag(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || drag.current) return;
    const middle = event.pointerType === "mouse" && event.button === 1;
    if (!middle && event.button !== 0) return;
    const temporaryPan = middle || (event.pointerType === "mouse" && spaceHeld.current);
    if (temporaryPan) event.preventDefault();
    wheelDelta.current = 0;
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
    if (event.key === " ") {
      event.preventDefault();
      spaceHeld.current = true;
      return;
    }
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
    onKeyUp(event: KeyboardEvent<HTMLDivElement>) {
      if (event.key === " ") spaceHeld.current = false;
    },
    onBlur() {
      spaceHeld.current = false;
    },
  };
}
