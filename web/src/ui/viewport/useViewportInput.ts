import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { EditorAction, EditorState, InkAction } from "../../editor/reducer";
import type { Point, Size } from "../../model/geometry";
import { strokePath, type StrokePoints } from "../../model/ink";
import type { NoteLayer } from "../../model/page";
import { unproject, type Viewport } from "../../model/viewport";
import { newId } from "../newId";

type SurfacePointer = ReactPointerEvent<HTMLDivElement>;

type Drag = {
  surface: HTMLDivElement;
  pointerId: number;
  origin: Point;
  start: Viewport;
} & (
  | { kind: "pan" }
  | { kind: "draw"; id: string; path: ReturnType<typeof strokePath>; frame?: number }
);

function relativePoint(event: PointerEvent, origin: Point) {
  return { x: event.clientX - origin.x, y: event.clientY - origin.y };
}

function release(active: Drag) {
  if (active.kind === "draw" && active.frame !== undefined) cancelAnimationFrame(active.frame);
  const { surface, pointerId } = active;
  if (surface.hasPointerCapture(pointerId)) surface.releasePointerCapture(pointerId);
}

// Arrow keys move the view, so the page travels in the opposite direction.
const arrowDisplacements = new Map<string, Point>([
  ["ArrowUp", { x: 0, y: 64 }],
  ["ArrowDown", { x: 0, y: -64 }],
  ["ArrowLeft", { x: 64, y: 0 }],
  ["ArrowRight", { x: -64, y: 0 }],
]);

export type ViewportInput = Pick<EditorState, "view" | "tools" | "activeEdit"> & {
  target: NoteLayer | undefined;
  onInput: (
    action:
      | InkAction
      | Extract<EditorAction, { type: "text/start" | "view/resize" | "view/pan" | "view/zoom" }>,
  ) => void;
};

export function useViewportInput({ view, tools, target, activeEdit, onInput }: ViewportInput) {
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
  const [preview, setPreview] = useState<{ id: string; points: StrokePoints } | null>(null);
  const wheelDelta = useRef(0);
  const spaceHeld = useRef(false);

  useLayoutEffect(() => {
    const active = drag.current;
    if (active?.kind === "draw" && active.id !== activeEdit?.id) {
      drag.current = null;
      release(active);
      setPreview(null);
    }
  }, [activeEdit, preview]);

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

  function schedulePreview(active: Extract<Drag, { kind: "draw" }>) {
    if (active.frame !== undefined) return;
    active.frame = requestAnimationFrame(() => {
      delete active.frame;
      if (drag.current === active) setPreview({ id: active.id, points: active.path.points() });
    });
  }

  function startDrag(event: SurfacePointer) {
    if (!event.isPrimary || drag.current) return;
    if (event.target instanceof Element && event.target.closest("[data-text-editor]")) return;
    const { currentTarget: surface, pointerId, pointerType } = event;
    const middle = pointerType === "mouse" && event.button === 1;
    if (!middle && event.button !== 0) return;
    const temporaryPan = middle || (pointerType === "mouse" && spaceHeld.current);
    if (temporaryPan || pointerType === "touch") event.preventDefault();
    const base = { surface, pointerId, start: view };
    if (temporaryPan || tools.selected === "pan") {
      drag.current = { ...base, kind: "pan", origin: { x: event.clientX, y: event.clientY } };
    } else if (tools.selected === "text") {
      if (!target) return;
      event.preventDefault();
      const at = unproject(view, relativePoint(event.nativeEvent, surface.getBoundingClientRect()));
      onInput({ type: "text/start", id: newId(), layerId: target.id, at });
      return;
    } else {
      const touch = pointerType === "touch";
      if (!target || (touch && !tools.drawWithTouch) || tools.selected === "eraser") return;
      const origin = surface.getBoundingClientRect();
      const point = unproject(view, relativePoint(event.nativeEvent, origin));
      const id = newId();
      drag.current = { ...base, kind: "draw", origin, id, path: strokePath(point, view.zoom) };
      onInput({ type: "ink/start", id, layerId: target.id, tool: tools.selected, touch });
      schedulePreview(drag.current);
    }
    wheelDelta.current = 0;
    surface.focus({ preventScroll: true });
    surface.setPointerCapture(pointerId);
  }

  function moveDrag(event: SurfacePointer) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const { start, origin } = active;
    if (active.kind === "pan") {
      onInput({ type: "view/pan", start, displacement: relativePoint(event.nativeEvent, origin) });
      return;
    }
    const samples = event.type === "pointermove" && event.nativeEvent.getCoalescedEvents?.();
    for (const sample of samples && samples.length ? samples : [event.nativeEvent]) {
      active.path.add(unproject(start, relativePoint(sample, origin)));
    }
    if (event.type === "pointermove") schedulePreview(active);
  }

  function endDrag(event: SurfacePointer) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const commit = event.type === "pointerup";
    if (commit) moveDrag(event);
    drag.current = null;
    if (active.kind === "draw") {
      setPreview(null);
      onInput(
        commit
          ? { type: "ink/draw", id: active.id, points: active.path.points() }
          : { type: "ink/cancel", id: active.id },
      );
    }
    release(active);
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
    preview,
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
