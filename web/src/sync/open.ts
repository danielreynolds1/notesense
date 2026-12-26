import { sameVersion, requireCurrent } from "../storage/catalogue";
import { transact } from "../storage/database";
import type { Ownership } from "../storage/writers";
import { ServiceError } from "./protocol";
import { download, headOf, install } from "./receive";
import { pending, readBase } from "./queue";
import type { AccountView } from "./view";
import type { Client } from "./client";
import { DocumentError } from "../storage/validation";

export async function refreshPage(
  view: AccountView,
  client: Client | null,
  id: string,
  valid: () => boolean,
  background = false,
  version?: string,
) {
  const { library } = view;
  const store = library.store;
  const cached = library.catalogue.get(id);
  if (!store || !valid()) return false;
  if (view.waiting(id)) return !version && !!cached;
  function recovered() {
    if (library.notice === view.downloads.get(id)) library.notice = null;
    view.downloads.delete(id);
  }
  const unavailable = (message: string) => {
    if (valid()) {
      view.downloads.set(id, message);
      if (!background) library.notice = message;
      library.changed();
    }
    return false;
  };
  if (!client && version) return unavailable("Reconnect and search again to check this match.");
  if (!client)
    return (
      !!cached || unavailable("Connect to download this page. It is not saved on this device.")
    );
  const current = library.sessions.get(id);
  const original = current?.base;
  const writer = current?.rights;
  const allowed = () =>
    valid() &&
    client.current() &&
    library.store === store &&
    library.sessions.get(id) === current &&
    !view.waiting(id) &&
    (!current ||
      (current.base === original &&
        !current.state.activeEdit &&
        !current.state.text &&
        !current.saving &&
        !current.dirty &&
        (!writer || (current.rights === writer && writer.current()))));
  if (!allowed()) return !version && !!cached;
  let acquired: Ownership | null = null;
  try {
    const { base, queue } = await transact(
      view.db,
      ["pins", "pending"],
      "readonly",
      async (table) => ({
        base: await readBase(table, id),
        queue: await pending(table, id),
      }),
    );
    if (queue || !allowed()) return !version && !!cached;
    if (cached && (!base || base.epoch !== client.account.epoch)) return !version && !!cached;
    const known = view.active(id);
    if (background && known && known.version === base?.head.version) return true;
    const head = await headOf(client, id, version);
    if (!allowed()) return false;
    if (base && head.version === base.head.version && base.writeId === cached?.writeId) {
      recovered();
      return true;
    }
    const local = cached
      ? original && sameVersion(original.entry, cached)
        ? original
        : await store.read(id)
      : null;
    requireCurrent(!local || (local.entry.writeId === base?.writeId && !local.recovery));
    const value = await download(
      client,
      head,
      local && base ? { snapshot: local, base } : undefined,
    );
    if (!allowed()) return false;
    if (!writer) {
      const claim = await store.claim(id);
      acquired = claim.owner;
      if (!acquired)
        return unavailable("Another tab is updating this page. Retry when it finishes.");
      requireCurrent(sameVersion(claim.entry, local?.entry));
    }
    const token = writer?.token ?? acquired!.token;
    const ready = () => allowed() && !!(writer?.current() ?? acquired?.current());
    const saved = await install(
      view.db,
      value,
      local,
      token,
      client.account.epoch,
      library.nextId(),
      ready,
    );
    if (!ready()) return false;
    view.remember(head);
    view.confirmed.set(id, {
      version: head.version,
      writeId: saved.entry.writeId,
      epoch: client.account.epoch,
    });
    recovered();
    library.received(saved);
    view.invalidate();
    return true;
  } catch (error) {
    if (!valid() || !client.current()) return false;
    if (version) {
      library.remote?.wake();
      library.notice = "Could not verify this result. The page may have changed. Retry the search.";
      library.changed();
      return false;
    }
    if (error instanceof ServiceError && error.code === "missing") {
      library.remote?.wake();
      return unavailable("This page is no longer active. Refresh the account to check Trash.");
    }
    const reason =
      error instanceof DocumentError
        ? error.message
        : error instanceof ServiceError && error.code === "stale"
          ? "The page changed while downloading."
          : "Could not download the latest page.";
    unavailable(
      reason +
        (cached ? " The last local copy is available. Retry to update." : " Retry when connected."),
    );
    return !!cached;
  } finally {
    await acquired?.release().catch(() => {});
  }
}
