import type { DocumentRevision, Drawing, Outline } from "../../model/background";
import { intersects, type Bounds } from "../../model/geometry";
import { hasArea, visibleRectangle, type Viewport } from "../../model/viewport";

function path(outline: Outline) {
  const p = new Path2D();
  for (const command of outline) {
    switch (command[0]) {
      case "M":
        p.moveTo(command[1], command[2]);
        break;
      case "L":
        p.lineTo(command[1], command[2]);
        break;
      case "Q":
        p.quadraticCurveTo(command[1], command[2], command[3], command[4]);
        break;
      case "C":
        p.bezierCurveTo(command[1], command[2], command[3], command[4], command[5], command[6]);
        break;
      case "Z":
        p.closePath();
        break;
    }
  }
  return p;
}

// The page can be kilometres tall. Test vertical ranges for small batches,
// visiting surviving instructions in their original paint order.
function indexDrawings(drawings: readonly Drawing[]) {
  const batches: { top: number; bottom: number; start: number; end: number }[] = [];
  for (let start = 0; start < drawings.length; start += 128) {
    const end = Math.min(start + 128, drawings.length);
    let top = Infinity,
      bottom = -Infinity;
    for (let i = start; i < end; i++) {
      const { bounds } = drawings[i]!;
      top = Math.min(top, bounds.top);
      bottom = Math.max(bottom, bounds.bottom);
    }
    batches.push({ top, bottom, start, end });
  }
  return (area: Bounds, paint: (item: Drawing) => void) => {
    for (const batch of batches) {
      if (batch.top > area.bottom || batch.bottom < area.top) continue;
      for (let i = batch.start; i < batch.end; i++) {
        const d = drawings[i]!;
        if (intersects(area, d.bounds)) paint(d);
      }
    }
  };
}

type Bitmap = { ready?: ImageBitmap; failed?: boolean };

export function documentPainter(revision: DocumentRevision) {
  const { layout, assets } = revision;
  const eachVisible = indexDrawings(layout.drawings);
  const outlines = new Map<number, Path2D>();
  const images = new Map(assets.map((a) => [a.id, a]));
  const cache = new Map<string, Bitmap>();
  let latest: (() => void) | undefined;
  let scheduled = 0;
  function repaint() {
    if (!scheduled)
      scheduled = requestAnimationFrame(() => {
        scheduled = 0;
        latest?.();
      });
  }
  function load(id: string) {
    const stored = images.get(id);
    if (!stored) return;
    const record: Bitmap = {};
    cache.set(id, record);
    createImageBitmap(new Blob([stored.bytes.slice()], { type: "image/png" })).then(
      (bitmap) => {
        if (cache.get(id) !== record) {
          bitmap.close();
          return;
        }
        record.ready = bitmap;
        repaint();
      },
      () => {
        if (cache.get(id) !== record) return;
        record.failed = true;
        repaint();
      },
    );
    return record;
  }
  function paint(canvas: HTMLCanvasElement, view: Viewport, ratio: number) {
    latest = () => paint(canvas, view, ratio);
    const { size, centre, zoom } = view;
    const width = Math.round(size.width * ratio),
      height = Math.round(size.height * ratio);
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx || !hasArea(size)) return;
    ctx.resetTransform();
    ctx.clearRect(0, 0, width, height);
    const sx = (zoom * width) / size.width,
      sy = (zoom * height) / size.height;
    const dx = width / 2 - centre.x * sx,
      dy = height / 2 - centre.y * sy;
    const used = new Set<string>();
    eachVisible(visibleRectangle(view), (record) => {
      if (record.kind === "run") {
        ctx.fillStyle = record.colour;
        for (const [id, x, y] of record.glyphs) {
          let p = outlines.get(id);
          if (!p) {
            p = path(layout.outlines[id]!);
            outlines.set(id, p);
          }
          ctx.setTransform(sx * record.size, 0, 0, -sy * record.size, dx + sx * x, dy + sy * y);
          ctx.fill(p);
        }
        return;
      }
      ctx.setTransform(sx, 0, 0, sy, dx, dy);
      const { left, top, right, bottom } = record.bounds;
      const w = right - left,
        h = bottom - top;
      if (record.kind === "rect") {
        ctx.fillStyle = record.colour;
        ctx.fillRect(left, top, w, h);
        return;
      }
      if (record.asset) {
        used.add(record.asset);
        const image = cache.get(record.asset) ?? load(record.asset);
        if (image?.ready) {
          ctx.drawImage(image.ready, left, top, w, h);
          return;
        }
        if (image && !image.failed) return;
      }
      ctx.fillStyle = "#fff7e6";
      ctx.fillRect(left, top, w, h);
      ctx.strokeStyle = "#a97937";
      // Keep the full placeholder border inside its reserved rectangle.
      const line = Math.min(1, w, h);
      ctx.lineWidth = line;
      ctx.strokeRect(left + line / 2, top + line / 2, w - line, h - line);
    });
    for (const [id, record] of cache)
      if (!used.has(id)) {
        record.ready?.close();
        cache.delete(id);
      }
  }
  function dispose() {
    latest = undefined;
    if (scheduled) cancelAnimationFrame(scheduled);
    scheduled = 0;
    for (const record of cache.values()) record.ready?.close();
    cache.clear();
    outlines.clear();
  }
  return { paint, dispose };
}
