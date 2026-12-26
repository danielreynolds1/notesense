import { ActionButton } from "../ActionButton";
import { useWorkspace } from "../workspace";

export function LibraryPicker() {
  const workspace = useWorkspace();
  if (!workspace) return null;
  const { library, access, client, offline, busy, message } = workspace;
  return (
    <section aria-label="Libraries" className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-1 rounded-xl bg-panel p-1">
        <ActionButton
          variant="tool"
          aria-pressed={!library.owner}
          disabled={busy}
          onClick={() => void workspace.select(false)}
        >
          This browser
        </ActionButton>
        {access && (
          <ActionButton
            variant="tool"
            aria-pressed={!!library.owner}
            disabled={busy}
            onClick={() => void workspace.select(true)}
          >
            Account
          </ActionButton>
        )}
        {!client && (!access || !offline) && (
          <ActionButton
            variant="text"
            disabled={busy || offline}
            onClick={() => void workspace.signIn()}
          >
            {access ? "Sign in again" : "Sign in"}
          </ActionButton>
        )}
        {access && (
          <ActionButton variant="text" disabled={busy} onClick={() => void workspace.signOut()}>
            Sign out
          </ActionButton>
        )}
      </div>
      <p className="px-1 text-xs leading-5 text-readout">
        {access ? (
          <>
            Account · {access.label} {offline ? "· Offline" : !client ? "· Sign in to sync" : ""}
          </>
        ) : offline ? (
          "Offline · Sign in when connected."
        ) : (
          "Use your account on other devices. Signing in keeps browser pages here."
        )}
      </p>
      {access && !library.owner && (
        <details className="px-1 text-xs text-readout">
          <summary className="cursor-pointer rounded-lg py-2 focus-visible:outline-2 focus-visible:outline-accent">
            Offline storage
          </summary>
          <p>
            Remove downloaded copies for {access.label} on this browser. Synced pages stay in the
            account. Pages in use or awaiting sync or recovery stay here.
          </p>
          <ActionButton
            variant="text"
            disabled={busy}
            onClick={() => void workspace.clearDownloads()}
          >
            Remove downloads
          </ActionButton>
        </details>
      )}
      {message && (
        <output className="rounded-lg bg-panel p-2 text-xs leading-5 text-readout">
          {message}
        </output>
      )}
    </section>
  );
}
