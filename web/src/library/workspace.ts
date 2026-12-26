import { openAccount, openDatabase } from "../storage/database";
import { localStore } from "../storage/local";
import { AccountSync } from "../sync/account";
import { removeDownloads } from "../sync/cache";
import { initialiseEpoch } from "../sync/queue";
import { Client, beginSignIn, sessionInfo, revoke } from "../sync/client";
import type { Account } from "../sync/protocol";
import { copySaved, type Outcome, type Selection } from "./copy";
import { Library } from "./library";

type Access = Omit<Account, "csrf">;
type Profile = { access: Access; selected: boolean } | { locked: string };
const profileKey = "notesense.profile";
const selectionKey = "notesense.selectedLibrary";
function profile(): Profile | null {
  try {
    const raw = localStorage.getItem(profileKey);
    if (!raw) return null;
    const value: Profile = JSON.parse(raw);
    if ("locked" in value && typeof value.locked === "string") return value;
    if (
      "access" in value &&
      typeof value.access?.owner === "string" &&
      /^[a-zA-Z0-9_-]{1,256}$/.test(value.access.owner) &&
      typeof value.access.context === "string" &&
      typeof value.access.epoch === "string" &&
      typeof value.access.label === "string"
    )
      return value;
  } catch {
    /* Private storage may be disabled. */
  }
  return null;
}
function save(value: Profile) {
  localStorage.setItem(profileKey, JSON.stringify(value));
}

export class Workspace {
  readonly browser: Library;
  library: Library;
  account: Library | null = null;
  access: Access | null = null;
  client: Client | null = null;
  offline = !navigator.onLine;
  message = "";
  busy = false;
  private generation = 0;
  private listeners = new Set<() => void>();
  private held = new Map<string, Library>();
  private refreshAbort: AbortController | undefined;
  private startup: Promise<void> | undefined;
  private closed = false;
  private opened = false;

  constructor(private nextId: () => string) {
    this.browser = this.make(null);
    this.library = this.browser;
  }

  private make(owner: string | null) {
    return new Library(
      async (disconnected) => {
        if (!owner) return localStore(await openDatabase("notesense", disconnected), this.nextId);
        const access = this.access;
        if (access?.owner !== owner) throw new Error("Sign in again to open this account.");
        const db = await openAccount(owner, disconnected);
        try {
          await initialiseEpoch(db, access.epoch);
          return localStore(db, this.nextId);
        } catch (error) {
          db.close();
          throw error;
        }
      },
      this.nextId,
      Date.now,
      owner,
    );
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.generation;
  changed = () => {
    if (this.closed) return;
    this.generation++;
    for (const listener of this.listeners) listener();
    this.library.changed();
  };
  start() {
    if (!this.startup) {
      window.addEventListener("storage", this.storage);
      window.addEventListener("offline", this.disconnected);
      window.addEventListener("online", this.reconnect);
      window.addEventListener("pageshow", this.check);
      document.addEventListener("visibilitychange", this.check);
      if ("serviceWorker" in navigator)
        void navigator.serviceWorker
          .register("/notesense-sw.js", { updateViaCache: "none" })
          .catch(() => {
            this.message = "Offline startup is unavailable. Reconnect and reload to try again.";
            this.changed();
          });
      const callback = new URL(location.href).searchParams.get("signin");
      if (callback) history.replaceState(null, "", "/");
      if (callback === "failed") {
        this.message = "Sign-in failed. Your browser pages are still here. Try signing in again.";
        this.browser.notice = this.message;
      }
      this.startup = this.refresh(true).finally(() => {
        this.opened = true;
      });
    }
    return this.startup;
  }
  private valid(context: string) {
    const current = profile();
    return current && "access" in current && current.access.context === context;
  }
  private storage = (event: StorageEvent) => {
    if (event.key !== profileKey && event.key !== null) return;
    if (this.access && !this.valid(this.access.context)) this.lock();
    const state = profile();
    if (state && "access" in state && !this.access) void this.refresh();
  };
  private check = () => {
    if (!this.opened || document.hidden) return;
    if (this.access && !this.valid(this.access.context)) this.lock();
    if (navigator.onLine) void this.refresh();
  };
  private disconnected = () => {
    this.refreshAbort?.abort();
    this.resetClient();
    this.offline = true;
    this.changed();
  };
  private reconnect = () => {
    void this.refresh();
  };
  private resetClient() {
    this.client?.stop();
    this.client = null;
    this.account?.remote?.connect(null);
  }
  private lock() {
    this.refreshAbort?.abort();
    this.resetClient();
    const old = this.account;
    sessionStorage.removeItem(selectionKey);
    this.access = null;
    this.account = null;
    this.library = this.browser;
    if (old) {
      old.remote?.stop();
      old.remote = null;
      // Settle before React unmounts the editor. A quota failure in another
      // tab remains accessible only after this same owner authenticates again.
      this.held.set(old.owner!, old);
      void old.settle().then(async (safe) => {
        if (!safe || this.held.get(old.owner!) !== old) return;
        this.held.delete(old.owner!);
        await old.close();
      });
    }
    this.changed();
  }
  private connect(access: Access, credentials: Account | null) {
    if (this.access && access.owner !== this.access.owner) this.lock();
    if (this.access?.context !== access.context) this.access = access;
    if (!this.account) {
      this.account = this.held.get(access.owner) ?? this.make(access.owner);
      this.held.delete(access.owner);
    }
    if (!credentials || this.client?.account.context !== credentials.context) {
      this.resetClient();
      if (credentials)
        this.client = new Client(
          credentials,
          () => !!this.valid(access.context) && this.access?.context === access.context,
          () => {
            this.resetClient();
            this.changed();
            void this.refresh();
          },
        );
    }
    this.account.remote ??= new AccountSync(this.account);
    this.account.remote.connect(this.client);
    this.changed();
  }
  async refresh(initial = false): Promise<void> {
    this.refreshAbort?.abort();
    const controller = (this.refreshAbort = new AbortController());
    const prior = profile();
    let selected = false;
    try {
      if (!navigator.onLine) throw new Error("Offline");
      const { account } = await sessionInfo(
        AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
      );
      if (controller.signal.aborted || this.closed) return;
      this.offline = false;
      const state = profile();
      // A session lookup started before another tab signed out or signed in
      // cannot reopen or replace that tab's grant.
      const contextOf = (value: Profile | null) =>
        value && ("access" in value ? value.access.context : "locked-" + value.locked);
      if (contextOf(state) !== contextOf(prior)) {
        if (this.access && !this.valid(this.access.context)) this.lock();
        return this.refresh();
      }
      if (state && "locked" in state && (!account || state.locked === account.context)) {
        if (this.access) this.lock();
        if (account) await revoke(account);
        const latest = profile();
        if (latest && "locked" in latest && latest.locked === state.locked) save({ locked: "" });
        this.changed();
        return;
      }
      if (account) {
        const { owner, label, epoch, context } = account;
        const access = { owner, label, epoch, context };
        selected = !!(state && "access" in state && state.selected && state.access.owner === owner);
        if (!state || !("access" in state) || state.access.context !== context)
          save({ access, selected });
        this.connect(access, account);
      } else if (state && "access" in state) {
        selected = state.selected;
        this.connect(state.access, null);
      } else this.changed();
    } catch {
      if (controller.signal.aborted || this.closed) return;
      this.offline = true;
      if (prior && "access" in prior && this.valid(prior.access.context)) {
        selected = prior.selected;
        this.connect(prior.access, null);
      } else this.changed();
    }
    if (initial && this.access && !this.browser.unsafe) {
      const tab = sessionStorage.getItem(selectionKey);
      if (tab === this.access.owner || (!tab && selected)) await this.select(true);
    }
  }

  private async safe() {
    if (await this.library.settle()) return true;
    this.message = "Finish your edit and retry any failed local saves before leaving this library.";
    return false;
  }
  private async action(work: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.message = "";
    this.changed();
    try {
      await work();
    } catch {
      this.message =
        "This action could not finish. Check your connection and browser storage, then retry.";
    } finally {
      this.busy = false;
      this.changed();
    }
  }
  select(account: boolean) {
    return this.action(async () => {
      const next = account ? this.account : this.browser;
      const access = this.access;
      if (!next || this.library === next || !access) return;
      await next.start();
      if (next.active?.base && !next.active.dirty) await next.open(next.active.id);
      if (!(await this.safe()) || !this.valid(access.context) || this.access !== access) return;
      const previous = this.library;
      save({ access, selected: account });
      sessionStorage.setItem(selectionKey, account ? access.owner : "browser");
      this.library = next;
      this.changed();
      await previous.suspend();
    });
  }
  async copy(selection: Selection, fresh: boolean): Promise<Outcome> {
    const { account, client } = this;
    if (!account || !client || this.library !== this.browser) return "changed";
    let result: Outcome = "unavailable";
    await this.action(async () => {
      const allowed = () =>
        this.client === client && this.account === account && this.library === this.browser;
      result = await copySaved(this.browser, account, client, selection, fresh, allowed);
      if (result === "copied" && allowed() && this.access && client.current()) {
        save({ access: this.access, selected: true });
        sessionStorage.setItem(selectionKey, this.access.owner);
        this.library = account;
        this.changed();
        await this.browser.suspend();
      }
    });
    return result;
  }
  clearDownloads() {
    return this.action(async () => {
      const { access, account } = this;
      if (!access || !account || this.library.owner || account.unsafe) return;
      const allowed = () =>
        !!this.valid(access.context) && this.account === account && !account.unsafe;
      const db = await openAccount(access.owner);
      try {
        const { removed, kept } = await removeDownloads(db, allowed, this.nextId);
        if (!allowed()) return;
        if (removed.length) {
          await account.close();
          this.account = this.make(access.owner);
          this.account.remote = new AccountSync(this.account);
          this.account.remote.connect(this.client);
        }
        this.message =
          "Removed " +
          removed.length +
          " downloaded pages. Kept " +
          kept +
          " in use or awaiting sync or recovery.";
      } finally {
        db.close();
      }
    });
  }
  signIn() {
    return this.action(async () => {
      if (!(await this.safe())) return;
      const { location: destination } = await beginSignIn();
      if (await this.safe()) location.assign(destination);
    });
  }
  signOut() {
    return this.action(async () => {
      const access = this.access;
      if (!access || !(await this.safe()) || this.access !== access || !this.valid(access.context))
        return;
      save({ locked: access.context });
      this.lock();
      await this.refresh();
      if (this.offline)
        this.message = "Signed out here. Server sign-out will finish when you reconnect.";
    });
  }
  async close() {
    this.closed = true;
    window.removeEventListener("storage", this.storage);
    window.removeEventListener("offline", this.disconnected);
    window.removeEventListener("online", this.reconnect);
    window.removeEventListener("pageshow", this.check);
    document.removeEventListener("visibilitychange", this.check);
    this.refreshAbort?.abort();
    this.resetClient();
    await Promise.all(
      [this.browser, this.account, ...this.held.values()].map((library) => library?.close()),
    );
  }
}
