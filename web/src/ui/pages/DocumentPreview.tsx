import { useLayoutEffect, useRef, useState } from "react";
import type { DocumentRevision } from "../../model/background";
import { DocumentSurface } from "../viewport/DocumentSurface";
import { ActionButton } from "../ActionButton";

export function DocumentPreview({ revision }: { revision: DocumentRevision }) {
  const scroller = useRef<HTMLElement>(null);
  const [actual, setActual] = useState(false);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    const element = scroller.current!;
    const measure = () => setSize({ width: element.clientWidth, height: element.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    measure();
    return () => observer.disconnect();
  }, []);
  const bounds = revision.layout.bounds;
  const width = bounds.right - bounds.left,
    height = bounds.bottom - bounds.top;
  const zoom = actual || !size.width ? 1 : Math.min(1, size.width / width);
  const centre = {
    x: bounds.left + (offset.x + size.width / 2) / zoom,
    y: bounds.top + (offset.y + size.height / 2) / zoom,
  };
  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted">Preview · {Math.round(zoom * 100)}%</span>
        <ActionButton
          variant="text"
          onClick={() => {
            scroller.current?.scrollTo(0, 0);
            setOffset({ x: 0, y: 0 });
            setActual(!actual);
          }}
        >
          {actual ? "Fit width" : "Actual size"}
        </ActionButton>
      </div>
      <section
        ref={scroller}
        aria-label="Document preview"
        onScroll={(e) => setOffset({ x: e.currentTarget.scrollLeft, y: e.currentTarget.scrollTop })}
        className="min-h-24 flex-1 overflow-auto overscroll-contain rounded-lg border border-line bg-white focus-visible:outline-2 focus-visible:outline-accent"
      >
        <div
          style={{
            width: Math.max(size.width, width * zoom),
            height: Math.max(size.height, height * zoom),
          }}
        >
          <div className="sticky top-0 left-0 overflow-hidden" style={size}>
            <DocumentSurface revision={revision} view={{ size, centre, zoom }} />
          </div>
        </div>
      </section>
    </>
  );
}
