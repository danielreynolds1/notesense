import { useEffect, useSyncExternalStore } from "react";
import type { Workspace } from "../library/workspace";
import { LibraryEditor } from "./LibraryEditor";
import { CurrentWorkspace } from "./workspace";

export function WorkspaceEditor({ workspace }: { workspace: Workspace }) {
  useSyncExternalStore(workspace.subscribe, workspace.snapshot);
  useEffect(() => {
    void workspace.start();
  }, [workspace]);
  return (
    <CurrentWorkspace.Provider value={workspace}>
      <LibraryEditor library={workspace.library} key={workspace.library.owner ?? "browser"} />
    </CurrentWorkspace.Provider>
  );
}
