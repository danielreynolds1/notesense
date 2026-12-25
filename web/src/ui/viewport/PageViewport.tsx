import type { ReactNode } from "react";
import type { Viewport } from "../../model/viewport";
import { useViewportInput, type OnViewportInput } from "./useViewportInput";

type PageViewportProps = {
  view: Viewport;
  onInput: OnViewportInput;
  children?: ReactNode;
};

export function PageViewport({ view, onInput, children }: PageViewportProps) {
  const input = useViewportInput(view, onInput);
  return (
    <div
      {...input}
      role="application"
      tabIndex={0}
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Space"
      aria-label="Page canvas"
      aria-describedby="pan-help"
      className="relative min-h-0 min-w-0 cursor-grab touch-none overflow-clip bg-white select-none [grid-area:canvas] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent active:cursor-grabbing"
    >
      {children}
    </div>
  );
}
