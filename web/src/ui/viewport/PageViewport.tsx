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
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
      aria-label="Page canvas"
      aria-describedby="pan-help"
      className="page-viewport"
    >
      {children}
    </div>
  );
}
