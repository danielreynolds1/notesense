import type { EditorAction } from "../editor/reducer";
import { openDatabase } from "../storage/database";
import { localStore } from "../storage/local";
import { access, Client, signIn } from "../repository/client";
import { Report } from "../repository/report";
import { loadPage, pagePath } from "../repository/load";
import { RepositoryError, type Head, type Hit, type Session } from "../repository/protocol";
import { Library } from "./library";

type Screen = "browser" | "checking" | "login" | "denied" | "offline" | "list" | "report";
type Changes = { rows: Head[]; since: string };
const warning = "Some changes have not been acknowledged. Leaving may lose them. Leave anyway?";

export class Workspace {
  readonly browser: Library;
  screen: Screen = "browser";
  report: Report | null = null;
  client: Client | null = null;
  message = "";
  refreshing = false;
  query = "";
  lastRow: { id: string; count: number } | null = null;
  listVersion = 0;
  private cursor = "";
  private identity: Session | null = null;
  private auth = new AbortController();
  private download: AbortController | undefined;
  private sending: { report: Report } | null = null;
  private version = 0;
  private listeners = new Set<() => void>();
  private finish: (() => void) | null = null;
  private channel: BroadcastChannel | undefined;
  private popup: Window | null = null;
  private interval: number | undefined;
  private resumeTo: Screen = "list";
  constructor(nextId: () => string) {
    this.browser = new Library(
      async (disconnected) => localStore(await openDatabase("notesense", disconnected), nextId),
      nextId,
    );
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  snapshot = () => this.version;
  changed = () => {
    this.version++;
    for (const listener of this.listeners) listener();
  };
  registerFinish = (finish: () => void) => {
    this.finish = finish;
    return () => {
      if (this.finish === finish) this.finish = null;
    };
  };
  start() {
    if (this.interval !== undefined) return;
    this.channel = new BroadcastChannel("notesense-access-v2");
    this.channel.onmessage = ({ data }) => {
      if (data === "logout") {
        this.clear();
        if (this.screen !== "browser") this.show("login");
        return;
      }
      if (data !== "login" && data !== "failed") return;
      this.popup?.close();
      this.popup = null;
      if (this.screen !== "browser")
        void this.reconnect(data === "failed" ? "Sign-in failed. Try again." : "");
    };
    window.addEventListener("offline", this.offline);
    window.addEventListener("beforeunload", this.warn);
    document.addEventListener("visibilitychange", this.visibility);
    window.addEventListener("pagehide", this.hide);
    window.addEventListener("pageshow", this.returned);
    this.interval = window.setInterval(this.poll, 15000);
    if (import.meta.env.PROD && "serviceWorker" in navigator)
      void navigator.serviceWorker
        .register("/notesense-sw.js", { updateViaCache: "none" })
        .catch(() => {
          this.browser.notice = "Offline startup unavailable. Reconnect and reload to try again.";
          this.browser.changed();
        });
    const callback = new URL(location.href).searchParams.get("signin");
    if (callback) {
      history.replaceState(null, "", "/");
      this.channel.postMessage(callback === "complete" ? "login" : "failed");
      void this.reconnect(callback === "complete" ? "" : "Sign-in failed. Try again.");
    }
  }
  private warn = (event: BeforeUnloadEvent) => {
    if (
      this.screen !== "browser" &&
      (this.browser.unsafe || this.report?.pending || this.report?.state.text)
    ) {
      event.preventDefault();
      event.returnValue = true;
    }
  };
  private visibility = () => {
    if (document.hidden) this.hide();
    else this.resume();
  };
  private returned = (e: PageTransitionEvent) => {
    if (e.persisted) this.resume();
  };
  private hide = () => {
    if (this.screen === "report" || this.screen === "list") {
      this.disconnect();
      this.show("checking");
    }
  };
  private resume() {
    if (this.screen === "checking" && !document.hidden) void this.reconnect();
  }
  private offline = () => {
    if (this.screen === "browser") return;
    this.disconnect();
    this.show("offline");
  };
  private show(screen: Screen, message = "") {
    this.screen = screen;
    this.message = message;
    this.changed();
  }
  private disconnect() {
    if (this.screen === "report" || this.screen === "list") this.resumeTo = this.screen;
    this.auth.abort();
    this.download?.abort();
    this.client?.close();
    this.client = null;
    this.sending = null;
    this.refreshing = false;
    this.cursor = "";
    // Finish live input into memory only, after invalidating the transport.
    this.finish?.();
    this.finish = null;
  }
  private clear() {
    this.disconnect();
    this.identity = null;
    this.report = null;
    this.search("");
    this.resumeTo = "list";
  }
  showAnalyses() {
    this.browser.flush();
    void this.reconnect();
  }
  showBrowser = () => {
    if (!this.canLeave()) return;
    this.clear();
    this.show("browser");
    void this.browser.resume();
  };
  private canLeave() {
    this.finish?.();
    return !this.report?.pending || window.confirm(warning);
  }
  async login() {
    const popup = window.open("about:blank", "_blank", "popup,width=540,height=720");
    if (!popup) {
      this.show("login", "Allow the sign-in window, then try again.");
      return;
    }
    popup.opener = null;
    this.popup = popup;
    this.auth.abort();
    this.auth = new AbortController();
    const { signal } = this.auth;
    try {
      const url = await signIn(signal);
      if (!signal.aborted) popup.location.replace(url);
    } catch {
      popup.close();
      if (!signal.aborted) this.show("login", "Sign-in unavailable. Try again.");
    }
  }
  async logout() {
    const client = this.client;
    if (!client || !this.canLeave()) return;
    const request = new Client(client.session);
    this.clear();
    this.show("checking");
    this.channel?.postMessage("logout");
    this.auth = new AbortController();
    const { signal } = this.auth;
    try {
      await request.json("/sign-out", {}, signal);
      if (!signal.aborted) this.show("login", "Signed out.");
    } catch {
      if (!signal.aborted)
        this.show(
          "login",
          "Could not confirm sign-out. Reconnect and sign out before sharing this device.",
        );
    } finally {
      request.close();
    }
  }
  async reconnect(message = "") {
    this.disconnect();
    if (!navigator.onLine) {
      this.show("offline");
      return;
    }
    this.show("checking");
    this.auth = new AbortController();
    const { signal } = this.auth;
    try {
      const { session } = await access(signal);
      if (signal.aborted) return;
      if (!session) {
        this.show("login", message);
        return;
      }
      if (
        this.identity &&
        (this.identity.author.id !== session.author.id || this.identity.epoch !== session.epoch)
      ) {
        this.report = null;
        this.search("");
        this.resumeTo = "list";
      }
      this.identity = session;
      const client = (this.client = new Client(session));
      const report = this.report;
      if (report) {
        const loaded = await loadPage(client, report.id, signal, report.remote);
        if (signal.aborted) return;
        report.merge(loaded);
        await this.drain(client, report);
        if (!client.current) return;
        // A receipt can acknowledge an older edit. Always reconcile again.
        const latest = await loadPage(client, report.id, signal, report.remote);
        if (signal.aborted) return;
        report.merge(latest);
      }
      if (this.resumeTo === "report" && report) this.show("report");
      else this.browse();
    } catch (e) {
      if (!signal.aborted) this.failed(e);
    }
  }
  failed(error: unknown) {
    const code = error instanceof RepositoryError ? error.code : "unavailable";
    if (code === "missing" || code === "forbidden" || code === "epoch" || code === "replay") {
      this.clear();
      this.show(
        "denied",
        "This report is no longer available. Check your access or choose another report.",
      );
    } else if (code === "sign_in") {
      this.disconnect();
      this.show("login", "Your session expired. Sign in again to continue.");
    } else this.offline();
  }
  search(value: string) {
    this.message = "";
    this.query = value;
    this.lastRow = null;
  }
  review(show: boolean) {
    if (!this.report?.problem) return;
    this.report.reviewing = show;
    this.changed();
  }
  browse = () => {
    this.finish?.();
    this.download?.abort();
    this.refreshing = false;
    this.listVersion++;
    this.show("list");
    void this.watchList();
  };
  private async watchList() {
    const client = this.client,
      version = this.listVersion;
    if (!client) return;
    const active = () => this.screen === "list" && client.current && version === this.listVersion;
    try {
      const result = await client.json<Changes>(
        "/changes" + (this.cursor ? "?since=" + encodeURIComponent(this.cursor) : ""),
      );
      if (!active()) return;
      this.cursor = result.since;
      if (result.rows.length) {
        this.listVersion++;
        this.changed();
      }
    } catch (e) {
      if (!active()) return;
      if (e instanceof RepositoryError && e.code === "cursor") {
        this.cursor = "";
        this.lastRow = null;
        if (this.report) void this.reconnect();
        else this.browse();
      } else this.failed(e);
    }
  }
  private poll = () => {
    if (document.hidden) return;
    if (this.screen === "list") void this.watchList();
    if (this.screen === "report" && !this.refreshing) void this.refresh();
  };
  async open(row: Head | Hit, count = 0) {
    const client = this.client;
    if (!client || this.screen !== "list") return;
    const same = this.report?.id === row.id ? this.report : null;
    if (!same && !this.canLeave()) return;
    this.download?.abort();
    this.download = new AbortController();
    const { signal } = this.download;
    this.show("checking");
    this.resumeTo = "list";
    try {
      const loaded = await loadPage(client, row.id, signal, same?.remote);
      if (signal.aborted || !client.current) return;
      if ("revision" in row && row.revision && row.revision !== loaded.view.latest) {
        this.browse();
        this.message = "Report corrected. Search results updated.";
        this.changed();
        return;
      }
      const report = same ?? new Report(loaded);
      if (same) report.merge(loaded);
      if ("revision" in row && row.revision)
        report.dispatch({ type: "view/revision", id: row.revision });
      this.report = report;
      this.lastRow = count ? { id: row.id, count } : null;
      this.show("report");
    } catch (e) {
      if (!signal.aborted && client.current) this.failed(e);
    }
  }
  dispatch = (action: EditorAction) => {
    const report = this.report;
    if (!report || this.screen !== "report" || report.reviewing) return;
    if (report.dispatch(action)) {
      this.changed();
      if (report.pending && this.client) void this.drain(this.client, report);
    }
  };
  async refresh() {
    const client = this.client,
      report = this.report;
    if (!client || !report || this.screen !== "report") return;
    this.download?.abort();
    this.download = new AbortController();
    const { signal } = this.download;
    this.refreshing = true;
    this.changed();
    try {
      const loaded = await loadPage(client, report.id, signal, report.remote);
      if (signal.aborted || !client.current || report !== this.report) return;
      report.merge(loaded);
    } catch (e) {
      if (!signal.aborted && client.current) this.failed(e);
    } finally {
      if (!signal.aborted) {
        this.refreshing = false;
        this.changed();
      }
    }
  }
  private async drain(client: Client, report: Report) {
    if (this.sending?.report === report || report.problem || !report.pending) return;
    const sending = (this.sending = { report });
    try {
      while (client.current && report === this.report && report.pending && !report.problem) {
        const request = report.next(client.session.epoch);
        if (!request) break;
        const result = await client.json<Parameters<Report["accept"]>[0]>(
          pagePath(report.id) + "/commits",
          request,
        );
        if (!client.current || report !== this.report) return;
        if (this.refreshing) {
          this.download?.abort();
          this.refreshing = false;
        }
        report.accept(result);
        this.changed();
      }
    } catch (e) {
      if (!client.current || report !== this.report) return;
      if (e instanceof RepositoryError && (e.code === "stale" || e.code === "invalid")) {
        try {
          const remote = await loadPage(client, report.id, this.auth.signal, report.remote);
          if (!client.current || report !== this.report) return;
          this.finish?.();
          report.merge(remote);
          report.problem = e.code === "stale" ? "conflict" : "failed";
          report.reviewing = true;
          this.changed();
        } catch (error) {
          if (client.current && report === this.report) this.failed(error);
        }
      } else this.failed(e);
    } finally {
      if (this.sending === sending) this.sending = null;
    }
  }
  resolve(apply: boolean) {
    if (this.screen !== "report" || !this.client || !this.report) return;
    this.report.resolve(apply);
    this.changed();
    void this.drain(this.client, this.report);
  }
  close() {
    window.clearInterval(this.interval);
    this.channel?.close();
    this.popup?.close();
    window.removeEventListener("offline", this.offline);
    window.removeEventListener("beforeunload", this.warn);
    document.removeEventListener("visibilitychange", this.visibility);
    window.removeEventListener("pagehide", this.hide);
    window.removeEventListener("pageshow", this.returned);
    this.clear();
    return this.browser.close();
  }
}
