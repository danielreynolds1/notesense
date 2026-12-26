import type { Library } from "../../library/library";
import type { Session } from "../../library/session";
import { ConflictReview } from "./ConflictReview";
import { ActionButton } from "../ActionButton";
import { useWorkspace } from "../workspace";

export function syncStatus(library: Library, session: Session, offline = false) {
  const sync = library.remote;
  if (!sync) return "";
  const id = session.id;
  if (sync.conflicts.has(id)) return "Review conflict";
  if (offline) return sync.waiting(id) ? "Offline · Pending" : "Offline";
  if (!sync.client) return "Sign in to sync";
  if (sync.failures.has(id)) return "Sync failed";
  if (sync.downloads.has(id)) return "Update failed";
  if (sync.sending.has(id)) return "Syncing";
  if (sync.waiting(id)) return "Pending sync";
  if (sync.error) return "Check sync";
  if (!session.base) return "Account";
  const base = sync.confirmed.get(id);
  if (
    !base ||
    base.epoch !== sync.client.account.epoch ||
    base.writeId !== session.base.entry.writeId ||
    base.version !== sync.active(id)?.version
  )
    return "Checking sync";
  return "Synced";
}

export function SyncDetails({ library, active }: { library: Library; active: Session }) {
  const workspace = useWorkspace();
  const sync = library.remote;
  if (!sync || !workspace) return null;
  const pending = new Set([
    ...sync.queues.keys(),
    ...sync.conflicts.keys(),
    ...sync.failures.keys(),
    ...sync.downloads.keys(),
  ]);
  async function retry() {
    if (!workspace || !sync) return;
    await workspace.refresh();
    if (workspace.account === library) sync.retry();
  }
  return (
    <section
      aria-label="Account sync"
      className="rounded-xl bg-panel px-3 py-2 text-xs leading-5 text-readout"
    >
      <div className="flex flex-wrap items-center justify-between gap-1">
        <output aria-live="polite" aria-atomic="true" className="font-medium">
          {active.title} · {syncStatus(library, active, workspace.offline)}
        </output>
        <ActionButton variant="text" disabled={workspace.busy} onClick={() => void retry()}>
          Retry sync
        </ActionButton>
      </div>
      {sync.error && <p>{sync.error}</p>}
      {pending.size > 0 && (
        <>
          <p>Changes waiting for sync live in this browser. Clearing site data can erase them.</p>
          <ul aria-label="Outstanding account changes">
            {[...pending].map((id) => {
              const label =
                library.catalogue.get(id)?.title ?? sync.active(id)?.title ?? "#" + id.slice(-6);
              const conflict = sync.conflicts.get(id);
              const failure = sync.failures.get(id) ?? sync.downloads.get(id);
              return (
                <li
                  key={id}
                  className="flex flex-wrap items-center justify-between gap-1 border-t border-line py-1"
                >
                  <span>
                    {label} ·{" "}
                    {failure ??
                      (sync.conflicts.has(id)
                        ? "Review conflict"
                        : sync.sending.has(id)
                          ? "Syncing"
                          : "Pending sync")}
                  </span>
                  {conflict && <ConflictReview library={library} conflict={conflict} />}
                  {failure && (
                    <ActionButton
                      variant="text"
                      label={"Retry sync for " + label}
                      onClick={() => void retry()}
                    >
                      Retry
                    </ActionButton>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}
