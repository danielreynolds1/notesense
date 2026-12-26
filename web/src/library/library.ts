import type { Known } from "../sync/pull";
import { applyLifecycle } from "../sync/retention";
import { resolveConflict, type Decision } from "../sync/resolve";
import { orderPages } from "../sync/search";
import { fold } from "../sync/fold";
import type { Hit } from "../sync/protocol";
import type { AccountSync } from "../sync/account";
import type { EditorAction } from "../editor/reducer";
import type { Preview } from "../importer/client";
import { createPage } from "../model/page";
import { requireCurrent, sameVersion, type CatalogueRow, type Entry } from "../storage/catalogue";
import type { NamedPage } from "../storage/document";
import { editions } from "../storage/editions";
import type { PageStore } from "../storage/local";
import type { Snapshot } from "../storage/pages";
import { DocumentError } from "../storage/validation";
import type { Ownership } from "../storage/writers";
import { describe, Session } from "./session";
import { Trash } from "./trash";

type Connect = (disconnected: () => void) => Promise<PageStore>;
export type Row = Pick<Entry, "id" | "title" | "editedAt">;
export const untitled = "Untitled page";
export type ImportDestination = "new" | "revision";
export type ImportAttempt = {
  current: () => boolean;
  cancel: () => void;
  confirm: (preview: Preview) => boolean;
};

function recent(a: Row, b: Row) {
  return b.editedAt - a.editedAt || a.id.localeCompare(b.id);
}

export class Library {
  store: PageStore | null = null;
  remote: AccountSync | null = null;
  active: Session | null = null;
  readonly sessions = new Map<string, Session>();
  readonly catalogue = new Map<string, Entry>();
  private invalid = new Map<string, Row>();
  readonly trash = new Trash(this);
  readonly unreadable = new Map<string, { message: string; recoverable: boolean }>();
  managing = false;
  unavailable: string | null = null;
  notice: string | null = null;
  activation = 0;
  private finishText: (() => void) | null = null;
  private listeners = new Set<() => void>();
  private version = 0;
  catalogueVersion = 0;
  private intent = 0;
  private importVisit = 0;
  private boot: Promise<void> | undefined;
  private connecting: Promise<void> | undefined;
  private lastWrite = Promise.resolve();
  private closed = false;

  constructor(
    private connect: Connect,
    readonly nextId: () => string,
    readonly now = Date.now,
    readonly owner: string | null = null,
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.version;
  registerFinish = (finish: () => void) => {
    this.finishText = finish;
    return () => {
      if (this.finishText === finish) this.finishText = null;
    };
  };
  changed = () => {
    if (this.closed) return;
    this.version++;
    for (const listener of this.listeners) listener();
  };

  start() {
    return (this.boot ??= this.startup());
  }

  private async startup() {
    const intent = this.intent;
    await this.ensureStore();
    await this.remote?.load().catch(() => {});
    const last = await this.store?.preference().catch(() => null);
    if (intent === this.intent && !this.closed)
      await this.fallback(typeof last === "string" ? last : undefined);
  }

  prepare() {
    return this.ensureStore();
  }

  visitGuard() {
    const { activation, intent, store } = this;
    return () =>
      !this.closed &&
      !this.managing &&
      this.activation === activation &&
      this.intent === intent &&
      this.store === store;
  }

  received(snapshot: Snapshot) {
    const { id } = snapshot.entry;
    this.catalogue.set(id, snapshot.entry);
    const session = this.sessions.get(id);
    if (!session) return;
    if (session === this.active) {
      session.replace(snapshot);
      this.activation++;
    } else {
      this.sessions.delete(id);
      void session.dispose();
    }
    this.changed();
  }

  private async ensureStore() {
    if (this.store || this.closed) return;
    this.connecting ??= this.openStore().finally(() => {
      this.connecting = undefined;
    });
    return this.connecting;
  }

  private async openStore() {
    let store: PageStore | undefined;
    try {
      store = await this.connect(() => {
        if (this.store !== store || this.closed) return;
        this.store = null;
        this.trash.stop();
        this.unavailable = "Local storage closed. Retry to reconnect.";
        for (const session of this.sessions.values()) void session.release();
        this.changed();
      });
      const rows = await store.list();
      if (this.closed) return store.close();
      this.store = store;
      this.unavailable = null;
      this.replaceRows(rows);
    } catch (error) {
      store?.close();
      this.unavailable = describe(error);
    }
    this.changed();
  }

  private replaceRows(rows: CatalogueRow[]) {
    this.catalogueVersion++;
    for (const id of this.invalid.keys()) this.unreadable.delete(id);
    this.invalid.clear();
    this.catalogue.clear();
    for (const row of rows) {
      if ("problem" in row) {
        this.invalid.set(row.id, row);
        this.unreadable.set(row.id, { message: row.problem, recoverable: false });
      } else this.catalogue.set(row.id, row);
    }
    this.trash.schedule();
    for (const [id, session] of this.sessions) {
      if (session === this.active || session.dirty || !session.base) continue;
      if (!sameVersion(session.base.entry, this.catalogue.get(id))) {
        this.sessions.delete(id);
        void session.dispose();
      }
    }
  }

  dismissNotice() {
    this.notice = null;
    this.changed();
  }

  async refresh() {
    const { store, intent, active } = this;
    if (!store) return;
    try {
      const rows = await store.list();
      if (store !== this.store || this.closed) return;
      this.replaceRows(rows);
      // A reader may have been suspended while the writer removed the page.
      // Never discard a protected local edit or interrupt a newer navigation.
      if (
        active?.readOnly &&
        !active.dirty &&
        active === this.active &&
        !this.managing &&
        intent === this.intent &&
        this.catalogue.get(active.id)?.deletedAt !== null
      ) {
        this.sessions.delete(active.id);
        void active.dispose();
        this.notice = active.title + " is no longer available in the active page list.";
        await this.fallback();
      }
    } catch (error) {
      this.notice = describe(error);
    }
    this.changed();
  }

  rows(query = ""): Row[] {
    const rows = new Map(this.invalid);
    for (const entry of this.catalogue.values())
      if (entry.deletedAt === null) rows.set(entry.id, entry);
    for (const session of this.sessions.values()) {
      if (session.dirty || session === this.active) rows.set(session.id, session);
    }
    this.remote?.merge(rows, this.catalogue);
    const search = fold(query.trim());
    const sorted = [...rows.values()].sort(this.owner ? orderPages : recent);
    return search ? sorted.filter((row) => fold(row.title).includes(search)) : sorted;
  }

  private async fallback(preferred?: string) {
    const intent = ++this.intent;
    const rows = this.rows().filter((row) => !this.remote || this.catalogue.has(row.id));
    const preferredRow = rows.find((row) => row.id === preferred);
    if (preferredRow) rows.unshift(...rows.splice(rows.indexOf(preferredRow), 1));
    for (const row of rows) {
      // Keep the explanation for the requested page. Later failures in the
      // same search are still reported on their individual catalogue rows.
      if (await this.visit(row.id, intent, row === rows[0])) return;
      if (this.intent !== intent || this.closed) return;
    }
    if (!this.closed && this.intent === intent) this.blank(false);
  }

  create(title = untitled) {
    if (this.managing) return;
    this.blank(true, title.trim() || untitled);
  }

  // Preview is local to the picker. No page, lease or save exists until the
  // current attempt is accepted. A completed autosave may change the head.
  beginImport(destination: ImportDestination): ImportAttempt | undefined {
    const { active, activation, intent } = this;
    if (!active || this.closed || this.managing) return;
    const { revisionId, page } = active.state;
    const expected = page.background;
    const token = ++this.importVisit;
    const current = () =>
      !this.closed &&
      !this.managing &&
      this.importVisit === token &&
      this.activation === activation &&
      this.intent === intent &&
      this.active === active &&
      active.state.page.background === expected &&
      active.state.revisionId === revisionId &&
      (destination === "new" || (!!revisionId && active.canAppend()));
    const cancel = () => {
      if (this.importVisit === token) this.importVisit++;
    };
    if (!current()) return;
    return {
      current,
      cancel,
      confirm: ({ revision, title }) => {
        if (!current()) return false;
        cancel();
        if (destination === "new") {
          this.newPage({
            title: title.trim() || untitled,
            page: createPage(this.nextId(), this.nextId(), revision),
          });
          return true;
        }
        if (!revisionId) return false;
        this.finishText?.();
        active.dispatch({ type: "background/append", revision, expected, from: revisionId });
        return active.state.page.background !== expected;
      },
    };
  }

  private blank(explicit: boolean, title = untitled) {
    this.newPage({ title, page: createPage(this.nextId(), this.nextId()) }, explicit);
  }

  private newPage(named: NamedPage, save = true) {
    this.intent++;
    const session = new Session(this, named);
    this.sessions.set(session.id, session);
    this.activate(session);
    if (save) session.commit();
  }

  async open(id: string, match?: Hit) {
    if (this.managing) return false;
    const intent = ++this.intent;
    const current = this.visitGuard();
    if (match && (!this.remote || id !== match.id || this.remote.waiting(id))) return false;
    if (this.remote && !(await this.remote.open(id, current, match?.version))) return false;
    if (this.closed || intent !== this.intent) return false;
    if (!(await this.visit(id, intent))) return false;
    if (
      match?.edition &&
      this.active?.id === id &&
      editions(this.active.state.page.background).at(-1)?.id === match.edition
    )
      this.dispatch(this.activation, { type: "view/revision", id: match.edition });
    return true;
  }

  private async visit(id: string, intent: number, report = true) {
    const prior = this.sessions.get(id);
    const invalid = this.invalid.get(id);
    if (invalid && !prior?.dirty) {
      if (report) this.notice = invalid.title + " — " + this.unreadable.get(id)?.message;
      this.changed();
      return false;
    }
    const store = this.store;
    if (
      prior &&
      (prior.dirty || !store || (!prior.readOnly && prior.rights?.current()) || !prior.base)
    ) {
      this.activate(prior);
      return true;
    }
    if (!store) return false;
    let owner: Ownership | null = null;
    try {
      await prior?.releasing;
      const access = await store.claim(id);
      owner = access.owner;
      if (this.closed || intent !== this.intent) return false;
      const { entry } = access;
      requireCurrent(entry && entry.deletedAt === null);
      const existing = prior && !prior.readOnly && sameVersion(prior.base?.entry, entry);
      const [loaded, place] = await Promise.all([
        existing ? null : store.read(id),
        store.preference(id).catch(() => null),
      ]);
      const recovery = loaded?.recovery;
      const recoverable = !!recovery && (await this.hasPrevious(store, id));
      if (this.closed || this.store !== store || intent !== this.intent) return false;
      const session = loaded ? new Session(this, loaded, loaded) : prior!;
      if (prior && session !== prior) void prior.dispose();
      if (session.viewFailed && owner && !session.readOnly) session.resetInput();
      else session.resetInput(place ?? null);
      session.setOwner(recovery ? null : owner);
      if (!recovery) owner = null;
      this.sessions.set(id, session);
      this.catalogue.set(id, session.base!.entry);
      if (recovery) this.unreadable.set(id, { message: recovery, recoverable });
      else this.unreadable.delete(id);
      this.activate(session);
      return true;
    } catch (error) {
      if (this.intent === intent && !this.closed) {
        const message = describe(error);
        if (error instanceof DocumentError) {
          const recoverable = await this.hasPrevious(store, id);
          if (this.intent !== intent || this.closed) return false;
          this.unreadable.set(id, { message, recoverable });
        }
        if (report) this.notice = (this.catalogue.get(id)?.title ?? "Page") + " — " + message;
        this.changed();
      }
      return false;
    } finally {
      await owner?.release().catch(() => {});
    }
  }

  private async hasPrevious(store: PageStore, id: string) {
    return (
      !!this.catalogue.get(id)?.previous &&
      store.read(id, "previous").then(
        () => true,
        () => false,
      )
    );
  }

  private activate(session: Session) {
    const outgoing = this.active;
    this.finishText?.();
    this.finishText = null;
    this.active = session;
    this.activation++;
    if (outgoing === session) session.resetInput();
    else if (outgoing) {
      outgoing.resetInput();
      outgoing.flushView();
      outgoing.releaseIfIdle();
      if (!outgoing.base && !outgoing.dirty) {
        this.sessions.delete(outgoing.id);
        void outgoing.dispose();
      }
    }
    this.rememberActive(session);
    if (session.base) this.remote?.observe(session.id);
    this.changed();
  }

  dispatch(visit: number, action: EditorAction) {
    if (visit !== this.activation || (this.managing && action.type !== "view/resize")) return;
    if (action.type === "view/revision" && this.active?.state.revisionId !== action.id) {
      this.importVisit++;
      this.finishText?.();
    }
    const state = this.active?.state;
    this.active?.dispatch(action);
    const current = this.active;
    if (
      this.remote &&
      current &&
      (state?.text || state?.activeEdit) &&
      !current.state.activeEdit &&
      !current.state.text &&
      !current.dirty
    )
      this.remote.wake();
  }

  rename(visit: number, title: string) {
    if (visit === this.activation && !this.managing) this.active?.rename(title);
  }

  saved(session: Session, first: boolean) {
    if (this.sessions.get(session.id) !== session || !session.base) return;
    this.catalogue.set(session.id, session.base.entry);
    this.remote?.local(session.id);
    if (first && this.active === session) this.rememberActive(session);
  }

  lost(session: Session) {
    if (session === this.active) {
      this.finishText?.();
      this.finishText = null;
      session.resetInput();
      this.activation++;
    }
    this.changed();
  }

  private rememberActive(session: Session) {
    const { store, activation } = this;
    const { rights, base } = session;
    if (!store || !rights || !base) return;
    this.lastWrite = this.lastWrite.then(async () => {
      if (this.closed || this.activation !== activation || session.rights !== rights) return;
      try {
        await store.remember(session.id, rights.token, base.entry.generation, "last");
        session.lastFailed = false;
      } catch {
        if (this.activation === activation) session.lastFailed = true;
      }
      this.changed();
    });
  }

  async retry(id: string) {
    await this.ensureStore();
    const session = this.sessions.get(id);
    if (!session || !this.store) return;
    if (session.dirty) session.submit(true);
    else if (session === this.active) {
      if (!session.rights && session.base) await this.open(id);
      else {
        if (session.lastFailed) this.rememberActive(session);
        if (session.viewFailed) session.retryView();
      }
    }
    this.changed();
  }

  canManage(visit: number, base: Snapshot) {
    const session = this.active;
    return (
      !this.closed &&
      !!this.store &&
      this.activation === visit &&
      session?.base === base &&
      !session.readOnly &&
      session.rights?.current() === true &&
      !session.state.text &&
      !session.dirty &&
      !session.saving
    );
  }

  async remove(visit: number, base: Snapshot) {
    const { active, store } = this;
    if (!active || !store || this.managing || !this.canManage(visit, base)) return;
    this.managing = true;
    this.intent++;
    this.changed();
    try {
      const trashed = await store.trash(base.entry, active.rights!.token, "remove");
      if (this.closed) return;
      this.catalogue.set(active.id, trashed);
      this.remote?.local(active.id);
      this.sessions.delete(active.id);
      this.trash.schedule();
      await active.dispose();
      if (!this.closed) await this.fallback();
    } catch (error) {
      this.notice = "Could not move the page to Trash. " + describe(error);
    } finally {
      this.managing = false;
      this.changed();
    }
  }

  async reconcileLifecycle(row: Entry, head: Known) {
    const { remote, store } = this;
    if (!remote || !store || this.managing || this.closed) return false;
    const { id } = row;
    const visit = this.visitGuard();
    const session = this.sessions.get(id);
    const writer = session?.rights;
    const current = () =>
      visit() &&
      remote === this.remote &&
      this.sessions.get(id) === session &&
      !remote.waiting(id) &&
      !session?.state.text &&
      !session?.state.activeEdit &&
      !session?.saving &&
      (!writer || (session?.rights === writer && writer.current()));
    if (!current()) return false;
    const claim = writer ? null : (await store.claim(id)).owner;
    const token = writer?.token ?? claim?.token;
    if (!token) return false;
    try {
      if (!(await applyLifecycle(remote.db, row, head, token, current, this.now))) return false;
      // The commit already checked the active editor. Never close a page on
      // which input began while the browser was confirming the transaction.
      if (current() && session) {
        this.sessions.delete(id);
        void session.dispose();
        if (this.active === session) {
          this.notice = row.title + " is no longer available in the active page list.";
          this.catalogue.delete(id);
          await this.fallback();
        }
      }
      return true;
    } finally {
      await claim?.release().catch(() => {});
    }
  }

  async resolve(decision: Decision, visit: number) {
    const { remote, store } = this;
    const { id, copyId } = decision.conflict;
    const session = this.sessions.get(id);
    const writer = session?.rights;
    if (!remote || !store || this.closed || this.managing || visit !== this.activation)
      return false;
    const intent = ++this.intent;
    const valid = () =>
      !this.closed &&
      store === this.store &&
      remote === this.remote &&
      intent === this.intent &&
      visit === this.activation &&
      this.sessions.get(id) === session &&
      !session?.dirty &&
      !session?.saving &&
      !session?.state.activeEdit &&
      !session?.state.text &&
      (!writer || (session?.rights === writer && writer.current()));
    this.managing = true;
    this.changed();
    try {
      const target = await resolveConflict(remote.db, decision, writer?.token, this.nextId, valid);
      if (this.closed) return true;
      if (session) {
        this.sessions.delete(id);
        await session.dispose();
      }
      remote.failures.delete(id);
      remote.downloads.delete(id);
      await remote.read(id);
      remote.local(id);
      if (target === copyId) remote.local(copyId);
      await this.refresh();
      if (!this.closed && intent === this.intent && this.active?.id === id)
        await this.fallback(target);
      return true;
    } catch {
      return false;
    } finally {
      this.managing = false;
      this.changed();
    }
  }

  async restoreTrash(row: Entry, visit: number) {
    if (this.managing || this.closed || !this.store || visit !== this.activation) return;
    this.managing = true;
    const intent = ++this.intent;
    this.changed();
    try {
      await this.trash.restore(row);
      if (this.intent === intent && !this.closed) await this.visit(row.id, intent);
    } catch (error) {
      this.notice = describe(error);
    } finally {
      this.managing = false;
      this.changed();
    }
  }

  async restorePrevious(visit: number, base: Snapshot) {
    const session = this.active;
    const store = this.store;
    if (!session || !store || this.managing || !base.entry.previous || !this.canManage(visit, base))
      return;
    this.managing = true;
    this.intent++;
    this.changed();
    try {
      const prior = await store.read(session.id, "previous");
      requireCurrent(this.canManage(visit, base) && sameVersion(base.entry, prior.entry));
      // Roll back notes and title, retaining the entire published sequence.
      const { background } = base.page;
      const current = editions(background);
      requireCurrent(
        !prior.recovery &&
          prior.page.background.kind === background.kind &&
          editions(prior.page.background).every((edition, i) => current[i]?.id === edition.id),
      );
      const restored = await store.save({
        page: { ...prior.page, background },
        title: prior.title,
        base,
        token: session.rights!.token,
        editedAt: this.now(),
        writeId: this.nextId(),
      });
      if (this.closed || this.active !== session) return;
      this.catalogue.set(session.id, restored.entry);
      this.remote?.local(session.id);
      session.replace(restored);
      this.notice = null;
      this.activate(session);
    } catch (error) {
      this.notice = "Could not restore the previous version. " + describe(error);
    } finally {
      this.managing = false;
      this.changed();
    }
  }

  async copy(id: string, visit: number, which: "current" | "previous" = "current") {
    if (this.activation !== visit || this.managing) return;
    const session = this.sessions.get(id);
    const intent = ++this.intent;
    const newId = this.nextId();
    if (session?.readOnly && session.dirty) {
      // Transfer the at-risk state into a fresh queue. The original remains in
      // the catalogue with the writer's saved contents.
      const page = { ...session.state.page, id: newId };
      this.sessions.delete(id);
      void session.dispose();
      this.newPage({ page, title: session.title + " (copy)" });
      return;
    }
    if (!this.store) return;
    try {
      const named = await this.store.copy(id, newId, which);
      if (this.intent === intent && !this.closed) {
        this.notice = null;
        this.newPage(named);
      }
    } catch (error) {
      this.notice = describe(error);
      this.changed();
    }
  }

  get unsafe() {
    return (
      this.managing ||
      !!this.active?.state.text ||
      [...this.sessions.values()].some((session) => session.dirty)
    );
  }

  flush() {
    for (const session of this.sessions.values()) {
      session.submit();
      session.flushView();
    }
  }

  // Commit a finished text session and wait for all local transactions before
  // navigating away. A failed save stays mounted for Retry.
  async settle() {
    this.finishText?.();
    this.flush();
    const writing = () => [...this.sessions.values()].some((session) => session.saving);
    if (writing())
      await new Promise<void>((resolve) => {
        const unsubscribe = this.subscribe(() => {
          if (writing()) return;
          unsubscribe();
          resolve();
        });
      });
    return !this.unsafe && !this.active?.state.activeEdit;
  }

  async suspend() {
    await this.lastWrite;
    await Promise.all([...this.sessions.values()].map((session) => session.release()));
  }

  async resume() {
    this.remote?.wake();
    await Promise.all([...this.sessions.values()].map((session) => session.rights?.check()));
    await this.refresh();
  }

  async close() {
    this.closed = true;
    this.remote?.stop();
    this.trash.stop();
    this.intent++;
    await Promise.all([...this.sessions.values()].map((session) => session.dispose()));
    this.store?.close();
  }
}
