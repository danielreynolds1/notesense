import { memo, useCallback } from "react";
import type { TextBox } from "../../model/text";
import { displayText } from "./layout";
import { readDocument } from "./schema";

export const TextContent = memo(function TextContent({
  box,
  zoom,
}: {
  box: TextBox;
  zoom: number;
}) {
  const { doc, bounds } = box;
  const mount = useCallback(
    (element: HTMLDivElement | null) => {
      if (element) displayText(element, readDocument(doc));
    },
    [doc],
  );
  return (
    <div
      ref={mount}
      data-text-id={box.id}
      className="note-text origin-top-left"
      style={{ width: bounds.right - bounds.left, transform: "scale(" + zoom + ")" }}
    />
  );
});
