import {
  initialiseEditor,
  reduceEditor,
  type EditorAction,
  type EditorState,
} from "../editor/reducer";
import { requireCurrent, sameVersion, StalePage } from "../storage/catalogue";
import type { NamedPage } from "../storage/document";
import type { PageStore } from "../storage/local";
import type { Snapshot } from "../storage/pages";
import type { Ownership } from "../storage/writers";
import { rememberView, withPreference } from "./place";
import { holdRights, type Rights } from "./rights";

type Host = {
  now: () => number;
  nextId: () => string;
  active: Session | null;
  store: PageStore | null;
  changed: () => void;
  saved: (session: Session, first: boolean) => void;
  lost: (session: Session) => void;
};

export function describe(error: unknown) {
  if (error instanceof Error && error.name === "QuotaExceededError")
    return "Browser storage is full. Free some space and retry.";
  return error instanceof Error ? error.message : "Local storage is unavailable.";
}

// Keep a page, its exact immutable history references and its save queue
// together. Switching pages never transfers an outstanding write to a new owner.
export class Session {
  readonly id: string;
  state: EditorState;
  title: string;
  editedAt: number;
  rights: Rights | null = null;
  readOnly = false;
  failure: string | null = null;
  saving = false;
  viewFailed = false;
  lastFailed = false;
  releasing: Promise<void> | undefined;
  private edit = 0;
  private savedEdit = 0;
  private uncertain: {
    writeId: string;
    edit: number;
    background: EditorState["page"]["background"];
  } | null = null;
  private viewTimer: ReturnType<typeof setTimeout> | undefined;
  private viewPending = false;
  private writingView = false;
  private disposed = false;

  constructor(
    private host: Host,
    named: NamedPage,
    public base: Snapshot | null = null,
  ) {
    this.id = named.page.id;
    this.state = initialiseEditor(named.page);
    if (!base && this.state.revisionId)
      this.state = reduceEditor(this.state, { type: "view/document" });
    this.title = named.title;
    this.editedAt = base?.entry.editedAt ?? host.now();
  }

  get dirty() {
    return this.edit !== this.savedEdit;
  }

  get placeFailed() {
    return this.viewFailed || this.lastFailed;
  }

  setOwner(owner: Ownership | null) {
    this.readOnly = !owner;
    this.rights = owner ? holdRights(owner, () => this.protect()) : null;
  }

  private protect() {
    this.readOnly = true;
    if (this.dirty) this.failure = new StalePage().message;
    void this.release();
    this.host.lost(this);
  }

  private canEdit() {
    if (this.readOnly || this.disposed) return false;
    if (this.rights && !this.rights.current()) {
      void this.rights.check();
      return false;
    }
    return true;
  }

  canAppend() {
    return this.canEdit() && (!this.base || !!this.rights);
  }

  dispatch(action: EditorAction) {
    // If ownership just expired, settle only the already-open box into the
    // protected local session. The reducer still checks the text session ID.
    const settling = action.type === "text/finish" && action.id === this.state.text?.id;
    if (this.disposed || (!action.type.startsWith("view/") && !settling && !this.canEdit())) return;
    const before = this.state;
    const next = reduceEditor(before, action);
    if (before === next) return;
    this.state = next;
    if (
      before.selectedLayerId !== next.selectedLayerId ||
      before.revisionId !== next.revisionId ||
      before.view.zoom !== next.view.zoom ||
      before.view.centre !== next.view.centre
    )
      this.scheduleView();
    // Revision choices are discrete. Flush them before a quick restart can
    // leave an earlier choice in storage. Camera drags still coalesce.
    if (action.type === "view/revision" && !this.readOnly) this.flushView();
    if (before.page !== next.page) {
      if (this.readOnly) this.failure = new StalePage().message;
      this.commit();
    } else this.host.changed();
  }

  rename(draft: string) {
    const title = draft.trim();
    if (!title || title === this.title || !this.canEdit()) return;
    this.title = title;
    this.commit();
  }

  commit() {
    this.edit++;
    this.editedAt = this.host.now();
    this.submit();
    this.host.changed();
  }

  submit(retry = false) {
    if (this.disposed || this.readOnly || this.saving || !this.dirty || (this.failure && !retry))
      return;
    this.saving = true;
    this.failure = null;
    void this.write(retry);
  }

  private async write(retry: boolean) {
    try {
      const store = this.host.store;
      if (!store) throw new Error("Local storage is unavailable. Keep this tab open and retry.");
      if (!this.rights) {
        const access = await store.claim(this.id);
        if (this.disposed || store !== this.host.store) {
          await access.owner?.release();
          return;
        }
        requireCurrent(access.owner);
        this.setOwner(access.owner);
      }
      const owner = this.rights;
      requireCurrent(owner && owner.current());
      if (retry) {
        const head = await store.lookup(this.id);
        const attempt = this.uncertain;
        if (
          attempt &&
          head?.writeId === attempt.writeId &&
          head.deletedAt === null &&
          head.generation === (this.base?.entry.generation ?? 1)
        ) {
          const snapshot = await store.read(this.id);
          requireCurrent(!snapshot.recovery && sameVersion(snapshot.entry, head));
          // The matching write ID proves which immutable editions were saved.
          // Restore their original identities after the structured clone.
          const stored = snapshot.page.background;
          const sent = attempt.background;
          requireCurrent(stored.kind === sent.kind);
          if (stored.kind === "document" && sent.kind === "document")
            requireCurrent(
              stored.revisions.length === sent.revisions.length &&
                stored.revisions.every((r, i) => r.id === sent.revisions[i]?.id),
            );
          this.acknowledge(
            { ...snapshot, page: { ...snapshot.page, background: sent } },
            attempt.edit,
          );
        } else requireCurrent(sameVersion(head, this.base?.entry));
      }
      if (!this.dirty || this.disposed) return;
      const edit = this.edit;
      const writeId = this.host.nextId();
      this.uncertain = { edit, writeId, background: this.state.page.background };
      const result = await store.save({
        base: this.base,
        token: owner.token,
        page: this.state.page,
        title: this.title,
        editedAt: this.editedAt,
        writeId,
      });
      if (this.disposed) return;
      requireCurrent(result.entry.id === this.id && result.entry.writeId === writeId);
      this.acknowledge(result, edit);
    } catch (error) {
      if (this.disposed) return;
      this.failure = describe(error);
      if (error instanceof StalePage) this.protect();
    } finally {
      this.saving = false;
      if (!this.disposed) {
        this.submit();
        this.releaseIfIdle();
        this.host.changed();
      }
    }
  }

  private acknowledge(snapshot: Snapshot, edit: number) {
    const first = !this.base;
    const published = this.base?.page.background !== snapshot.page.background;
    this.base = snapshot;
    this.savedEdit = edit;
    this.uncertain = null;
    this.host.saved(this, first);
    if (published) this.flushView();
  }

  replace(snapshot: Snapshot) {
    const place = rememberView(this.state);
    this.base = snapshot;
    this.state = withPreference(initialiseEditor(snapshot.page), place);
    this.title = snapshot.title;
    this.editedAt = snapshot.entry.editedAt;
    this.retryView();
  }

  // Keep only settled view and history. A new visit starts in Pan and receives
  // current dimensions from the mounted canvas.
  resetInput(preference: unknown = rememberView(this.state)) {
    const { page, history, tools } = this.state;
    this.state = withPreference(
      { ...initialiseEditor(page), history, tools: { ...tools, selected: "pan" } },
      preference,
    );
  }

  private scheduleView() {
    if (this.readOnly) return;
    this.viewPending = true;
    this.viewTimer ??= setTimeout(() => this.flushView(), 150);
  }

  flushView() {
    clearTimeout(this.viewTimer);
    this.viewTimer = undefined;
    const { store } = this.host;
    if (
      !store ||
      this.disposed ||
      this.readOnly ||
      !this.rights ||
      !this.base ||
      this.writingView ||
      !this.viewPending
    )
      return;
    this.writingView = true;
    this.viewPending = false;
    void store
      .remember(this.id, this.rights.token, this.base.entry.generation, rememberView(this.state))
      .then(() => {
        this.viewFailed = false;
      })
      .catch(() => {
        this.viewFailed = true;
      })
      .finally(() => {
        this.writingView = false;
        if (this.viewPending) this.flushView();
        this.releaseIfIdle();
        this.host.changed();
      });
  }

  retryView() {
    this.viewPending = true;
    this.flushView();
  }

  releaseIfIdle() {
    if (!this.rights) return;
    const leaving = this.rights.releaseIfIdle(
      this.host.active === this,
      this.dirty || this.saving || this.writingView,
    );
    if (leaving) {
      this.releasing = leaving;
      this.rights = null;
    }
  }

  release() {
    if (this.rights) {
      this.releasing = this.rights.release();
      this.rights = null;
    }
    return this.releasing;
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.viewTimer);
    return this.release();
  }
}
