import {
  selectedRevision,
  type Background,
  type DocumentRevision,
  type Attachment,
} from "./background";
import type { Bounds, Point } from "./geometry";
import type { NoteItem } from "./page";

export function translateItem(item: NoteItem, delta: Point): NoteItem {
  const { x, y } = delta;
  const { left, top, right, bottom } = item.bounds;
  const bounds = { left: left + x, top: top + y, right: right + x, bottom: bottom + y };
  if (item.kind === "text") return { ...item, bounds };
  const move = (p: Point) => ({ x: p.x + x, y: p.y + y });
  const [first, ...rest] = item.points;
  return { ...item, bounds, points: [move(first), ...rest.map(move)] };
}

// Fractions outside [0,1] preserve relationships to labels in the margin.
export function relativeCentre(item: NoteItem, from: Bounds) {
  const { left, right, top, bottom } = item.bounds;
  const x = left / 2 + right / 2;
  const y = top / 2 + bottom / 2;
  const u = (x - from.left) / (from.right - from.left);
  const v = (y - from.top) / (from.bottom - from.top);
  return { x, y, u, v };
}

export function placeItem(item: NoteItem, from: Bounds, to: Bounds): NoteItem {
  if (from === to) return item;
  const { x, y, u, v } = relativeCentre(item, from);
  const dx = to.left + u * (to.right - to.left) - x;
  const dy = to.top + v * (to.bottom - to.top) - y;
  if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new RangeError("Invalid anchor geometry");
  return dx || dy ? translateItem(item, { x: dx, y: dy }) : item;
}

const indexes = new WeakMap<DocumentRevision, ReadonlyMap<string, Bounds>>();
export function regions(revision: DocumentRevision) {
  let index = indexes.get(revision);
  if (!index) {
    const usable = new Map<string, Bounds>();
    const seen = new Set<string>();
    for (const { key, bounds } of revision.layout.regions) {
      if (seen.has(key)) {
        usable.delete(key);
        continue;
      }
      seen.add(key);
      if (
        key.trim() &&
        bounds.right > bounds.left &&
        bounds.bottom > bounds.top &&
        Object.values(bounds).every(Number.isFinite)
      )
        usable.set(key, bounds);
    }
    indexes.set(revision, usable);
    index = usable;
  }
  return index;
}

type Match = { revision: DocumentRevision; bounds: Bounds };
export type Placement = { item: NoteItem; missing: boolean; binding?: Attachment };
export type Frame = {
  revision: DocumentRevision;
  resolve: (item: NoteItem) => Placement;
};

// A view indexes the newest compatible region at or before its edition.
// Reference rectangles can come from later editions. Keep no navigation state.
const frames = new WeakMap<Background, Frame>();
export function frame(background: Background, id?: string | null): Frame | undefined {
  if (background.kind === "white") return;
  const revision = selectedRevision(background, id);
  if (!revision) return;
  const cached = frames.get(background);
  if (cached?.revision === revision) return cached;
  const byId = new Map(background.revisions.map((r) => [r.id, r]));
  const preceding = new Map<string, Match>();
  for (const r of background.revisions) {
    for (const [key, bounds] of regions(r)) preceding.set(key, { revision: r, bounds });
    if (r === revision) break;
  }
  const result: Frame = {
    revision,
    resolve(item) {
      const { binding } = item;
      if (!binding) return { item, missing: false };
      const saved = byId.get(binding.reference);
      const origin = saved && regions(saved).get(binding.key);
      if (!origin) throw new RangeError("Missing saved anchor reference");
      const target = preceding.get(binding.key);
      if (!target) return { item, missing: true, binding };
      return {
        item: placeItem(item, origin, target.bounds),
        missing: target.revision !== revision,
        binding: { key: binding.key, reference: target.revision.id },
      };
    },
  };
  frames.set(background, result);
  return result;
}
