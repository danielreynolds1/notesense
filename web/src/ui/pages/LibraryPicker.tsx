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
      {message && (
        <output className="rounded-lg bg-panel p-2 text-xs leading-5 text-readout">
          {message}
        </output>
      )}
    </section>
  );
}
