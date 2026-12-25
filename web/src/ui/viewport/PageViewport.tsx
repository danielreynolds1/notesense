import type { ReactNode } from "react";
import { useViewportInput, type OnViewportInput } from "./useViewportInput";

type PageViewportProps = {
  onInput: OnViewportInput;
  children?: ReactNode;
};

export function PageViewport({ onInput, children }: PageViewportProps) {
  const input = useViewportInput(onInput);
  return (
    <div {...input} role="application" aria-label="Page canvas" className="page-viewport">
      {children}
    </div>
  );
}
