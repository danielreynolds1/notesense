import {
  initialiseEditor,
  reduceEditor,
  type EditorState,
  type EditorAction,
} from "../editor/reducer";
import { itemChange } from "../model/itemChanges";
import type { NoteLayer, NoteItem, Page } from "../model/page";
import { encodeItem } from "../storage/document";
import { newId } from "../ui/newId";
import { equalItem, type Loaded } from "./load";
import { RepositoryError, type Commit, type LayerEdit, type Outcome } from "./protocol";

type Change = {
  id: string;
  before: NoteLayer | undefined;
  after: NoteLayer | undefined;
  request?: Commit;
};
const byId = (page: Page, id: string) => page.layers.find((layer) => layer.id === id);

function delta({ id, before, after }: Change, base: string | undefined): LayerEdit {
  if (!base && after && !before && after.by?.mine)
    return { kind: "create", id, name: after.name, audience: after.by.audience };
  if (!base) throw new RepositoryError("stale");
  if (!before) return { kind: "restore", id, base };
  if (!after) return { kind: "remove", id, base };
  if (before.name !== after.name) return { kind: "rename", id, base, name: after.name };
  const diff = itemChange(before.items, after.items);
  const updated = new Set(diff.after.slots.map((s) => s.item.id));
  return {
    kind: "items",
    id,
    base,
    remove: diff.before.slots.map((s) => s.item.id).filter((key) => !updated.has(key)),
    put: diff.after.slots.map((s) => [s.index, encodeItem(s.item)]),
  };
}

// Apply only the explicitly changed items to the latest accepted layer.
// A concurrent addition with an unrelated identity must survive reapplication.
function reapply(current: NoteLayer, before: NoteLayer, after: NoteLayer) {
  const diff = itemChange(before.items, after.items);
  const remove = new Set(diff.before.slots.map((s) => s.item.id));
  const put = new Map(diff.after.slots.map((s) => [s.item.id, s.item]));
  const items: NoteItem[] = [];
  for (const item of current.items) {
    const replacement = put.get(item.id);
    if (replacement) {
      items.push(replacement);
      put.delete(item.id);
    } else if (!remove.has(item.id)) items.push(item);
  }
  for (const { item, index } of diff.after.slots)
    if (put.has(item.id)) items.splice(index, 0, item);
  return { ...current, items, name: before.name === after.name ? current.name : after.name };
}
function presented(remote: NoteLayer, local?: NoteLayer) {
  if (!local) return remote;
  const old = new Map(local.items.map((item) => [item.id, item]));
  const items = remote.items.map((item) => {
    const prior = old.get(item.id);
    return prior && equalItem(prior, item) ? prior : item;
  });
  if (
    local.name === remote.name &&
    local.by?.author.name === remote.by?.author.name &&
    items.length === local.items.length &&
    items.every((item, i) => item === local.items[i])
  )
    return local;
  return { ...remote, items, visible: local.visible, locked: local.locked };
}

// Only this tab owns these pending actions. No page or request is persisted.
export class Report {
  state: EditorState;
  private versions = new Map<string, string>();
  private changes: Change[] = [];
  problem: "conflict" | "failed" | null = null;
  reviewing = false;
  acknowledged = false;
  constructor(public remote: Loaded) {
    this.state = initialiseEditor(remote.page);
    for (const layer of remote.view.layers) this.versions.set(layer.id, layer.version);
  }
  get pending() {
    return this.changes.length > 0;
  }
  get id() {
    return this.remote.view.id;
  }
  get review() {
    const first = this.changes[0];
    if (!first || !this.problem) return null;
    const current = byId(this.remote.page, first.id);
    const candidate = byId(this.state.page, first.id);
    return {
      current,
      candidate,
      canApply: !!current?.by?.mine && !!first.before && this.problem === "conflict",
    };
  }
  dispatch(action: EditorAction) {
    const prior = this.state;
    const next = reduceEditor(prior, action);
    if (next === prior) return false;
    this.state = next;
    if (prior.page === next.page) return true;
    const seen = new Set([...prior.page.layers, ...next.page.layers].map((l) => l.id));
    for (const id of seen) {
      const before = byId(prior.page, id),
        after = byId(next.page, id);
      if (before === after || !(after ?? before)?.by?.mine) continue;
      if (before && after && before.name === after.name && before.items === after.items) continue;
      this.changes.push({ id, before, after });
    }
    return true;
  }
  next(epoch: string) {
    const change = this.changes[0];
    if (!change || this.problem) return;
    return (change.request ??= {
      epoch,
      format: 2,
      mutation: newId(),
      edits: [delta(change, this.versions.get(change.id))],
    });
  }
  accept(outcome: Outcome) {
    const first = this.changes[0],
      row = outcome.versions[0];
    if (
      !first ||
      !row ||
      row[0] !== first.id ||
      !row[1] ||
      outcome.mutation !== first.request?.mutation
    )
      throw new RepositoryError("unavailable");
    this.changes.shift();
    this.versions.set(first.id, row[1]);
    this.acknowledged = true;
  }
  // Reuse the editor, including its live text session, history and view. Keep
  // the original base version for every protected target until input settles.
  merge(remote: Loaded) {
    this.remote = remote;
    const state = this.state;
    const protectedIds = new Set(this.changes.map((c) => c.id));
    const active = state.text ?? state.activeEdit;
    if (active) protectedIds.add(active.layerId);
    const incoming = new Map(remote.page.layers.map((layer) => [layer.id, layer]));
    const layers: NoteLayer[] = [];
    for (const layer of state.page.layers) {
      const current = incoming.get(layer.id);
      if (protectedIds.has(layer.id)) layers.push(layer);
      else if (current) layers.push(presented(current, layer));
      incoming.delete(layer.id);
    }
    for (const extra of incoming.values()) if (!protectedIds.has(extra.id)) layers.push(extra);
    for (const layer of remote.view.layers)
      if (!protectedIds.has(layer.id)) this.versions.set(layer.id, layer.version);
    const target = layers.find((l) => l.id === state.selectedLayerId);
    const selection =
      state.selection &&
      target &&
      [...state.selection.ids].every((id) => target.items.some((i) => i.id === id))
        ? state.selection
        : null;
    this.state = {
      ...state,
      page: { ...remote.page, layers },
      selection,
      selectedLayerId: target?.id ?? "",
    };
  }
  resolve(apply: boolean) {
    const review = this.review,
      first = this.changes[0];
    if (!review || !first || (apply && !review.canApply)) return;
    const { current, candidate } = review;
    const { id } = first;
    const other = this.changes.filter((c) => c.id !== id);
    const retry: Change[] = [];
    let result = current;
    if (apply && current && first.before) {
      if (!candidate) {
        retry.push({ id, before: current, after: undefined });
        result = undefined;
      } else {
        const next = reapply(current, first.before, candidate);
        if (next.name !== current.name) {
          result = { ...current, name: next.name };
          retry.push({ id, before: current, after: result });
        }
        if (
          next.items.length !== current.items.length ||
          next.items.some((item, i) => item !== current.items[i])
        ) {
          retry.push({ id, before: result, after: next });
          result = next;
        }
      }
    }
    const version = this.remote.view.layers.find((l) => l.id === id)?.version;
    if (version) this.versions.set(id, version);
    this.changes = [...retry, ...other];
    this.problem = null;
    this.reviewing = false;
    const { page, history } = this.state;
    const layers = page.layers.filter((l) => l.id !== id);
    const index = page.layers.findIndex((l) => l.id === id);
    if (result) layers.splice(index < 0 ? layers.length : index, 0, presented(result, candidate));
    const retained = history.undo.filter((entry) => entry.layerId !== id);
    if (apply && current && result && current.items !== result.items) {
      retained.push({
        kind: "content",
        label: "Reapply edit",
        pageId: this.id,
        layerId: id,
        change: itemChange(current.items, result.items),
      });
    }
    this.state = {
      ...this.state,
      page: { ...page, layers },
      selection: null,
      selectedLayerId:
        !result && this.state.selectedLayerId === id ? "" : this.state.selectedLayerId,
      history: { undo: retained, redo: history.redo.filter((e) => e.layerId !== id) },
    };
  }
}
