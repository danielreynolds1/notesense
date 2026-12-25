import { useRef, type KeyboardEvent, type PointerEvent, type RefObject } from "react";
import type { LayerPlacement } from "../../model/page";

export type DragPreview = {
  kind: "drag";
  id: string;
  placement: LayerPlacement | null;
};

type Gesture = {
  handle: HTMLButtonElement;
  pointerId: number;
  x: number;
  y: number;
  scrollFrame?: number;
};

// The panel is front to back. The two gaps beside the source keep its current order.
function gapAt(list: HTMLOListElement, { handle, x, y }: Gesture): LayerPlacement | null {
  const frame = list.getBoundingClientRect();
  if (x < frame.left || x >= frame.right || y < frame.top || y >= frame.bottom) return null;

  let previous: string | undefined;
  for (const child of list.children) {
    const id = child.getAttribute("data-layer-id");
    const bounds = child.getBoundingClientRect();
    if (id === null) {
      // The background is fixed. Only the gap above it is a drop location.
      if (y >= bounds.top) return null;
      break;
    }
    if (y < bounds.top + bounds.height / 2) {
      if (id === handle.value || previous === handle.value) return null;
      return { targetId: id, side: "above" };
    }
    previous = id;
  }
  if (!previous || previous === handle.value) return null;
  return { targetId: previous, side: "below" };
}

export function useLayerDrag(
  list: RefObject<HTMLOListElement | null>,
  preview: (drag: DragPreview) => void,
  finish: (id: string, placement: LayerPlacement | null) => void,
) {
  const gesture = useRef<Gesture | null>(null);

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0 || gesture.current) return;
    const handle = event.currentTarget;
    handle.focus({ preventScroll: true });
    handle.setPointerCapture(event.pointerId);
    gesture.current = { handle, pointerId: event.pointerId, x: event.clientX, y: event.clientY };
    preview({ kind: "drag", id: handle.value, placement: null });
  }

  function refresh() {
    const active = gesture.current;
    if (!active || !list.current) return;
    preview({ kind: "drag", id: active.handle.value, placement: gapAt(list.current, active) });

    // A stationary finger at the edge can reach rows outside the visible list.
    // Scrolling triggers the next measurement and stops naturally at either end.
    if (active.scrollFrame !== undefined) return;
    active.scrollFrame = requestAnimationFrame(() => {
      delete active.scrollFrame;
      const panel = list.current;
      if (!panel || gesture.current !== active) return;
      const { left, right, top, bottom } = panel.getBoundingClientRect();
      const { x, y } = active;
      if (x < left || x >= right || y < top || y >= bottom) return;
      const edge = 24;
      if (y < top + edge) panel.scrollTop -= 10;
      else if (y > bottom - edge) panel.scrollTop += 10;
    });
  }

  function move(event: PointerEvent<HTMLButtonElement>) {
    const active = gesture.current;
    if (active?.pointerId !== event.pointerId) return;
    active.x = event.clientX;
    active.y = event.clientY;
    refresh();
  }

  function end(placement: LayerPlacement | null) {
    const active = gesture.current;
    if (!active) return;
    gesture.current = null;
    if (active.scrollFrame !== undefined) cancelAnimationFrame(active.scrollFrame);
    const { handle, pointerId } = active;
    if (handle.hasPointerCapture(pointerId)) handle.releasePointerCapture(pointerId);
    finish(handle.value, placement);
  }

  function release(event: PointerEvent<HTMLButtonElement>) {
    const active = gesture.current;
    if (active?.pointerId !== event.pointerId) return;
    if (event.type !== "pointerup" || !list.current) return end(null);
    end(gapAt(list.current, { ...active, x: event.clientX, y: event.clientY }));
  }

  function cancelOnEscape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key === "Escape") end(null);
  }

  return {
    handle: {
      onPointerDown: start,
      onPointerMove: move,
      onPointerUp: release,
      onPointerCancel: release,
      onLostPointerCapture: release,
      onKeyDown: cancelOnEscape,
      onBlur: () => end(null),
    },
    onScroll: refresh,
  };
}
