import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Library } from "./library/library";
import { Workspace } from "./library/workspace";
import { openDatabase } from "./storage/database";
import { localStore } from "./storage/local";
import { LibraryEditor } from "./ui/LibraryEditor";
import { WorkspaceEditor } from "./ui/WorkspaceEditor";
import { newId } from "./ui/newId";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");

const app = document.querySelector('meta[name="notesense-service"][content="v2"]')
  ? new Workspace(newId)
  : new Library(
      async (disconnected) => localStore(await openDatabase("notesense", disconnected), newId),
      newId,
    );
if (import.meta.hot) import.meta.hot.dispose(() => void app.close());

createRoot(root).render(
  <StrictMode>
    {app instanceof Workspace ? (
      <WorkspaceEditor workspace={app} />
    ) : (
      <LibraryEditor library={app} />
    )}
  </StrictMode>,
);
