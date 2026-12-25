import type { EditorAction } from "../editor/reducer";
import { createPage } from "../model/page";
import { requireCurrent, sameVersion, type Entry } from "../storage/catalogue";
import type { NamedPage } from "../storage/document";
import type { PageStore } from "../storage/local";
import { DocumentError } from "../storage/validation";
import type { Ownership } from "../storage/writers";
import { describe, Session } from "./session";

type Connect = (disconnected: () => void) => Promise<PageStore>;
export type Row = Pick<Entry, "id" | "title" | "editedAt">;
export const untitled = "Untitled page";

function recent(a: Row, b: Row) {
  return b.editedAt - a.editedAt || a.id.localeCompare(b.id);
}

export class Library {
  store: PageStore | null = null;
  active: Session | null = null;
  readonly sessions = new Map<string, Session>();
  readonly catalogue = new Map<string, Entry>();
  readonly unreadable = new Map<string, string>();
  unavailable: string | null = null;
  notice: string | null = null;
  activation = 0;
  opening = true;
  private finishText: (() => void) | null = null;
  private listeners = new Set<() => void>();
  private version = 0;
  private intent = 0;
  private boot: Promise<void> | undefined;
  private connecting: Promise<void> | undefined;
  private lastWrite = Promise.resolve();
  private closed = false;

  constructor(
    private connect: Connect,
    readonly nextId: () => string,
    readonly now = Date.now,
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
    const last = await this.store?.preference().catch(() => null);
    if (intent === this.intent && !this.closed)
      await this.fallback(typeof last === "string" ? last : undefined);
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

  private replaceRows(rows: Entry[]) {
    this.catalogue.clear();
    for (const row of rows) this.catalogue.set(row.id, row);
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
    const store = this.store;
    if (!store) return;
    try {
      const rows = await store.list();
      if (store === this.store) this.replaceRows(rows);
    } catch (error) {
      this.notice = describe(error);
    }
    this.changed();
  }

  rows(query = ""): Row[] {
    const rows = new Map<string, Row>();
    for (const entry of this.catalogue.values())
      if (entry.deletedAt === null) rows.set(entry.id, entry);
    for (const session of this.sessions.values()) {
      if (session.dirty || session === this.active) rows.set(session.id, session);
    }
    const search = query.trim().toLowerCase();
    return [...rows.values()]
      .filter((row) => row.title.toLowerCase().includes(search))
      .sort(recent);
  }

  private async fallback(preferred?: string) {
    const intent = ++this.intent;
    const rows = this.rows();
    const preferredRow = rows.find((row) => row.id === preferred);
    if (preferredRow) rows.unshift(...rows.splice(rows.indexOf(preferredRow), 1));
    for (const row of rows) {
      if (await this.visit(row.id, intent)) return;
      if (this.intent !== intent || this.closed) return;
    }
    if (!this.closed && this.intent === intent) this.blank(false);
  }

  create(title = untitled) {
    this.blank(true, title.trim() || untitled);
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

  async open(id: string) {
    return this.visit(id, ++this.intent);
  }

  private async visit(id: string, intent: number) {
    const prior = this.sessions.get(id);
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
      const existing = prior && sameVersion(prior.base?.entry, entry);
      const [loaded, place] = await Promise.all([
        existing ? null : store.read(id),
        store.preference(id).catch(() => null),
      ]);
      if (this.closed || this.store !== store || intent !== this.intent) return false;
      const session = loaded ? new Session(this, loaded, loaded) : prior!;
      if (prior && session !== prior) void prior.dispose();
      session.resetInput(place ?? null);
      session.setOwner(owner);
      owner = null;
      this.sessions.set(id, session);
      this.catalogue.set(id, session.base!.entry);
      this.unreadable.delete(id);
      this.activate(session);
      return true;
    } catch (error) {
      if (this.intent === intent && !this.closed) {
        const message = describe(error);
        if (error instanceof DocumentError) this.unreadable.set(id, message);
        this.notice = (this.catalogue.get(id)?.title ?? "Page") + " — " + message;
        this.changed();
      }
      return false;
    } finally {
      await owner?.release().catch(() => {});
    }
  }

  private activate(session: Session) {
    const outgoing = this.active;
    this.finishText?.();
    this.finishText = null;
    this.active = session;
    this.activation++;
    this.opening = false;
    if (outgoing && outgoing !== session) {
      outgoing.resetInput();
      outgoing.flushView();
      outgoing.releaseIfIdle();
      if (!outgoing.base && !outgoing.dirty) {
        this.sessions.delete(outgoing.id);
        void outgoing.dispose();
      }
    }
    this.rememberActive(session);
    this.changed();
  }

  dispatch(visit: number, action: EditorAction) {
    if (visit === this.activation) this.active?.dispatch(action);
  }

  rename(visit: number, title: string) {
    if (visit === this.activation) this.active?.rename(title);
  }

  saved(session: Session, first: boolean) {
    if (this.sessions.get(session.id) !== session || !session.base) return;
    this.catalogue.set(session.id, session.base.entry);
    if (first && this.active === session) this.rememberActive(session);
  }

  lost(session: Session) {
    if (session === this.active) {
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

  async copy(id: string, visit: number) {
    if (this.activation !== visit) return;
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
      const named = await this.store.copy(id, newId);
      if (this.intent === intent && !this.closed) this.newPage(named);
    } catch (error) {
      this.notice = describe(error);
      this.changed();
    }
  }

  get unsafe() {
    return (
      !!this.active?.state.text || [...this.sessions.values()].some((session) => session.dirty)
    );
  }

  flush() {
    for (const session of this.sessions.values()) {
      session.submit();
      session.flushView();
    }
  }

  async resume() {
    await Promise.all([...this.sessions.values()].map((session) => session.rights?.check()));
    await this.refresh();
  }

  async close() {
    this.closed = true;
    this.intent++;
    await Promise.all([...this.sessions.values()].map((session) => session.dispose()));
    this.store?.close();
  }
}
