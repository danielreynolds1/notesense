import { memo, useLayoutEffect, useMemo, useRef } from "react";
import type { DocumentRevision } from "../../model/background";
import type { Viewport } from "../../model/viewport";
import { documentPainter } from "./documentPainter";

type Props = { revision: DocumentRevision; view: Viewport };
export const DocumentSurface = memo(function DocumentSurface({ revision, view }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const painter = useMemo(() => documentPainter(revision), [revision]);
  const description = useMemo(
    () =>
      revision.layout.drawings
        .map((item) => (item.kind === "image" ? item.alt : item.kind === "run" ? item.text : ""))
        .join(" ")
        .replace(/\s+/g, " ")
        .trim(),
    [revision],
  );
  useLayoutEffect(() => () => painter.dispose(), [painter]);
  useLayoutEffect(() => {
    const target = canvas.current!;
    const redraw = () => painter.paint(target, view, window.devicePixelRatio);
    redraw();
    window.addEventListener("resize", redraw);
    return () => window.removeEventListener("resize", redraw);
  }, [view, painter]);
  return (
    <canvas
      ref={canvas}
      className="pointer-events-none absolute inset-0 size-full select-none"
      aria-label={description || revision.source.name}
    />
  );
});
