import { onTestFinished, vi } from "vitest";

type Sample = readonly [number, number];
type Options = PointerEventInit & { samples?: Sample[] | null; dispatchTo?: Element };

// Chromium cannot capture an invented pointer ID. Only stub capture on this one surface.
// Positions are CSS pixels from the centre, independent of toolbar and panel dimensions.
export function syntheticPointer(surface: Element) {
  const captured = new Set<number>();
  const set = vi.spyOn(surface, "setPointerCapture").mockImplementation((id) => {
    captured.add(id);
  });
  const has = vi.spyOn(surface, "hasPointerCapture").mockImplementation((id) => captured.has(id));
  const release = vi.spyOn(surface, "releasePointerCapture").mockImplementation((id) => {
    captured.delete(id);
  });
  onTestFinished(() => {
    set.mockRestore();
    has.mockRestore();
    release.mockRestore();
  });

  return (
    type: string,
    x = 0,
    y = 0,
    { samples, dispatchTo = surface, ...options }: Options = {},
  ) => {
    const rect = surface.getBoundingClientRect();
    const point = (dx: number, dy: number) =>
      new PointerEvent(type, {
        pointerType: "pen",
        pointerId: 7,
        isPrimary: true,
        button: 0,
        bubbles: true,
        cancelable: true,
        clientX: rect.left + rect.width / 2 + dx,
        clientY: rect.top + rect.height / 2 + dy,
        ...options,
      });
    const event = point(x, y);
    if (samples !== undefined) {
      Object.defineProperty(event, "getCoalescedEvents", {
        value: samples === null ? undefined : () => samples.map(([dx, dy]) => point(dx, dy)),
      });
    }
    dispatchTo.dispatchEvent(event);
  };
}

export function nextFrame() {
  return new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
}
