import { useEffect, useSyncExternalStore } from "react";
import type { Workspace } from "../library/workspace";
import { LibraryEditor } from "./LibraryEditor";
import { CurrentWorkspace } from "./workspace";
import { EditorSurface } from "./Editor";
import { ReportHeader } from "./pages/ReportHeader";
import { AnalysisList } from "./pages/AnalysisList";
import { ActionButton } from "./ActionButton";

function AccessScreen({ workspace }: { workspace: Workspace }) {
  const { screen, message, report } = workspace;
  const description =
    screen === "offline"
      ? "Analyses unavailable. A connection is required."
      : screen === "login"
        ? "Sign in to view shared analyses."
        : screen === "denied"
          ? "Access unavailable"
          : "Checking access…";
  return (
    <main className="grid h-dvh place-items-center bg-panel p-4 text-ink">
      <section className="flex max-w-md flex-col gap-4 rounded-2xl border border-line bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <img src="/notesense.svg" className="size-8" alt="NoteSense" />
          <h1 className="text-lg font-bold">Analyses</h1>
        </div>
        <output>{description}</output>
        {message && <p>{message}</p>}
        {report?.pending && (
          <p role="alert">
            Save unconfirmed. Reconnect as the same reader to reconcile pending edits. Reloading or
            closing this tab may lose them.
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          {screen === "login" ? (
            <ActionButton variant="primary" onClick={() => void workspace.login()}>
              Sign in
            </ActionButton>
          ) : (
            screen !== "checking" && (
              <ActionButton variant="primary" onClick={() => void workspace.reconnect()}>
                {screen === "denied" ? "Return to analyses" : "Reconnect"}
              </ActionButton>
            )
          )}
          <ActionButton variant="text" onClick={workspace.showBrowser}>
            This browser
          </ActionButton>
        </div>
      </section>
    </main>
  );
}
export function WorkspaceEditor({ workspace }: { workspace: Workspace }) {
  useSyncExternalStore(workspace.subscribe, workspace.snapshot);
  useEffect(() => {
    workspace.start();
  }, [workspace]);
  const { screen, report } = workspace;
  useEffect(() => {
    if (screen === "denied" || screen === "login" || screen === "offline")
      document.querySelector<HTMLButtonElement>("main button")?.focus();
  }, [screen]);
  return (
    <CurrentWorkspace.Provider value={workspace}>
      {screen === "browser" ? (
        <LibraryEditor library={workspace.browser} />
      ) : screen === "report" && report ? (
        <EditorSurface
          key={report.id}
          state={report.state}
          send={workspace.dispatch}
          registerFinish={workspace.registerFinish}
          focusCanvas
          header={<ReportHeader workspace={workspace} report={report} />}
        />
      ) : screen === "list" ? (
        <AnalysisList workspace={workspace} key={workspace.listVersion} />
      ) : (
        <AccessScreen workspace={workspace} />
      )}
    </CurrentWorkspace.Provider>
  );
}
