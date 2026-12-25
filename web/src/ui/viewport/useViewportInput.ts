import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { EditorAction, EditorState, InkAction } from "../../editor/reducer";
import { selectedItems, type SelectionAction } from "../../editor/selection";
import { eraserPath } from "../../model/eraser";
import type { Point, Size } from "../../model/geometry";
import { strokePath } from "../../model/ink";
import type { NoteLayer } from "../../model/page";
import { itemAt, selectionPath, type Enclosure } from "../../model/selection";
import { unproject, type Viewport } from "../../model/viewport";
import { newId } from "../newId";
import { transformPath, type TransformEdit } from "./transformPath";

type SurfacePointer = ReactPointerEvent<HTMLDivElement>;

type ContentDrag = { id: string; frame?: number } & (
  | { kind: "move" | "resize"; path: ReturnType<typeof transformPath> }
  | { kind: "select"; path: ReturnType<typeof selectionPath> }
  | { kind: "draw"; path: ReturnType<typeof strokePath> }
  | { kind: "erase"; path: ReturnType<typeof eraserPath>; cursor: Point | null }
);
type Edit =
  | TransformEdit
  | Extract<InkAction, { type: "ink/draw" | "ink/erase" }>
  | (Extract<SelectionAction, { type: "selection/set" }> & { outline: Enclosure | null });
type Preview = { edit: Edit; cursor: Point | null };

function snapshot(active: ContentDrag): Edit {
  if (active.kind === "select")
    return { type: "selection/set", id: active.id, ...active.path.snapshot() };
  if (active.kind === "draw")
    return { type: "ink/draw", id: active.id, points: active.path.points() };
  if (active.kind === "erase") return { type: "ink/erase", id: active.id, ids: active.path.ids() };
  return active.path.snapshot(active.id);
}

type Drag = {
  surface: HTMLDivElement;
  pointerId: number;
  origin: Point;
  start: Viewport;
} & ({ kind: "pan" } | ContentDrag);

function relativePoint(event: PointerEvent, origin: Point) {
  return { x: event.clientX - origin.x, y: event.clientY - origin.y };
}

function release(active: Drag) {
  if (active.kind !== "pan" && active.frame !== undefined) cancelAnimationFrame(active.frame);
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
  selection?: EditorState["selection"];
  target: NoteLayer | undefined;
  onInput: (
    action:
      | InkAction
      | SelectionAction
      | Extract<EditorAction, { type: "text/start" | "view/resize" | "view/pan" | "view/zoom" }>,
  ) => void;
};

export function useViewportInput({
  view,
  tools,
  target,
  activeEdit,
  selection = null,
  onInput,
}: ViewportInput) {
  const ref = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const surface = ref.current;
    if (!surface) return;
    let previous: Size | undefined;
    function measure({ width, height }: Size) {
      if (width === previous?.width && height === previous.height) return;
      previous = { width, height };
      onInput({ type: "view/resize", size: previous });
    }
    // A newly activated page starts without dimensions. Project its saved
    // contents before the first paint instead of waiting a frame for resize.
    measure(surface.getBoundingClientRect());
    const observer = new ResizeObserver(([entry]) => {
      if (entry) measure(entry.contentRect);
    });
    observer.observe(surface);
    return () => observer.disconnect();
  }, [onInput]);

  const drag = useRef<Drag | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const wheelDelta = useRef(0);
  const spaceHeld = useRef(false);

  const finish = useCallback(
    (commit: boolean) => {
      const active = drag.current;
      if (!active) return;
      // Releasing capture can itself fire lostpointercapture. Drop ownership first.
      drag.current = null;
      release(active);
      if (active.kind === "pan") return;
      setPreview(null);
      onInput(
        commit
          ? snapshot(active)
          : {
              type:
                active.kind === "draw" || active.kind === "erase"
                  ? "ink/cancel"
                  : "selection/cancel",
              id: active.id,
            },
      );
    },
    [onInput],
  );

  useLayoutEffect(() => {
    const active = drag.current;
    if (active && active.kind !== "pan" && active.id !== activeEdit?.id) finish(false);
  });

  useLayoutEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") finish(false);
    };
    const blur = () => {
      spaceHeld.current = false;
      finish(false);
    };
    window.addEventListener("keydown", escape);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", escape);
      window.removeEventListener("blur", blur);
      finish(false);
    };
  }, [finish]);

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

  function schedulePreview(active: ContentDrag) {
    if (active.frame !== undefined) return;
    active.frame = requestAnimationFrame(() => {
      delete active.frame;
      if (drag.current === active) {
        setPreview({
          edit: snapshot(active),
          cursor: active.kind === "erase" ? active.cursor : null,
        });
      }
    });
  }

  function startDrag(event: SurfacePointer) {
    if (event.target instanceof Element && event.target.closest("[data-text-editor]")) return;
    const { currentTarget: surface, pointerId, pointerType } = event;
    // A pen and a finger can both be primary. An ignored finger must not steal focus.
    const touch = pointerType === "touch";
    if (touch) event.preventDefault();
    if (!event.isPrimary || drag.current) return;
    const middle = pointerType === "mouse" && event.button === 1;
    if (!middle && event.button !== 0) return;
    const temporaryPan = middle || (pointerType === "mouse" && spaceHeld.current);
    const handle =
      event.target instanceof Element
        ? event.target.closest<HTMLElement>("[data-transform]")?.dataset.transform
        : undefined;
    if (temporaryPan) event.preventDefault();
    const base = { surface, pointerId, start: view };
    if (temporaryPan || tools.selected === "pan") {
      drag.current = { ...base, kind: "pan", origin: { x: event.clientX, y: event.clientY } };
    } else if (tools.selected === "select" || handle) {
      if (!target) return;
      event.preventDefault();
      const origin = surface.getBoundingClientRect();
      const local = relativePoint(event.nativeEvent, origin);
      const point = unproject(view, local);
      const id = newId();
      const hit = handle ? undefined : itemAt(target, point);
      if (handle === "resize") {
        const [box] = selectedItems(target, selection);
        if (box?.kind !== "text" || selection?.ids.size !== 1) return;
        drag.current = {
          ...base,
          kind: "resize",
          origin,
          id,
          path: transformPath(local, view.zoom, box),
        };
      } else if (handle === "move" || (hit && selection?.ids.has(hit.id))) {
        drag.current = {
          ...base,
          kind: "move",
          origin,
          id,
          path: transformPath(local, view.zoom, null, hit?.id),
        };
      } else {
        drag.current = {
          ...base,
          kind: "select",
          origin,
          id,
          path: selectionPath(target, point, tools.shape, hit),
        };
      }
      onInput({ type: "selection/start", operation: drag.current.kind, id, layerId: target.id });
      schedulePreview(drag.current);
    } else if (tools.selected === "text") {
      if (!target) return;
      event.preventDefault();
      const at = unproject(view, relativePoint(event.nativeEvent, surface.getBoundingClientRect()));
      onInput({ type: "text/start", id: newId(), layerId: target.id, at });
      return;
    } else {
      if (!target || (touch && !tools.drawWithTouch)) return;
      if (!touch && pointerType !== "mouse" && pointerType !== "pen") return;
      const origin = surface.getBoundingClientRect();
      const local = relativePoint(event.nativeEvent, origin);
      const point = unproject(view, local);
      const id = newId();
      drag.current =
        tools.selected === "eraser"
          ? {
              ...base,
              kind: "erase",
              origin,
              id,
              path: eraserPath(
                target.items.filter((item) => item.kind === "stroke"),
                point,
                view.zoom,
              ),
              cursor: pointerType === "mouse" ? null : local,
            }
          : { ...base, kind: "draw", origin, id, path: strokePath(point, view.zoom) };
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
      const local = relativePoint(sample, origin);
      active.path.add(
        active.kind === "move" || active.kind === "resize" ? local : unproject(start, local),
      );
      if (active.kind === "erase" && active.cursor) active.cursor = local;
    }
    if (event.type === "pointermove") schedulePreview(active);
  }

  function endDrag(event: SurfacePointer) {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    const commit = event.type === "pointerup";
    if (commit) moveDrag(event);
    finish(commit);
  }

  function onKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.target !== event.currentTarget || event.metaKey || event.altKey || event.ctrlKey)
      return;
    if (drag.current) {
      if (event.key === " " || arrowDisplacements.has(event.key)) event.preventDefault();
      return;
    }
    if (event.key === "Delete" && selection && target) {
      event.preventDefault();
      onInput({ type: "selection/delete" });
      return;
    }
    if (event.key === "Enter" && target && selection?.ids.size === 1) {
      const [item] = selectedItems(target, selection);
      if (item?.kind === "text") {
        event.preventDefault();
        onInput({ type: "text/start", id: newId(), layerId: target.id, itemId: item.id });
      }
      return;
    }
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
    preview: preview?.edit.id === activeEdit?.id ? preview : null,
    ref,
    onPointerDown: startDrag,
    onPointerMove: moveDrag,
    onPointerUp: endDrag,
    onPointerCancel: endDrag,
    onLostPointerCapture: endDrag,
    onKeyDown,
    onKeyUp(event: ReactKeyboardEvent<HTMLDivElement>) {
      if (event.key === " ") spaceHeld.current = false;
    },
    onBlur() {
      spaceHeld.current = false;
    },
  };
}
