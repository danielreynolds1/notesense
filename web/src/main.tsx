import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Library } from "./library/library";
import { openDatabase } from "./storage/database";
import { localStore } from "./storage/local";
import { LibraryEditor } from "./ui/LibraryEditor";
import { newId } from "./ui/newId";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");

const library = new Library(
  async (disconnected) => localStore(await openDatabase("notesense", disconnected), newId),
  newId,
);
if (import.meta.hot) import.meta.hot.dispose(() => void library.close());

createRoot(root).render(
  <StrictMode>
    <LibraryEditor library={library} />
  </StrictMode>,
);
