import { useEffect, useRef } from "react";
import type { EditorAction } from "../../editor/reducer";
import type { Size } from "../../model/geometry";

export type OnViewportInput = (action: Extract<EditorAction, { type: "view/resize" }>) => void;

export function useViewportInput(onInput: OnViewportInput) {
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

  return { ref };
}
