import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createPage } from "./model/page";
import { Editor } from "./ui/Editor";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");

const page = createPage(crypto.randomUUID(), crypto.randomUUID());

createRoot(root).render(
  <StrictMode>
    <Editor initialPage={page} />
  </StrictMode>,
);
