import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createPage } from "./model/page";
import { Editor } from "./ui/Editor";
import { newId } from "./ui/newId";
import "./styles.css";

const root = document.getElementById("root");
if (!root) throw new Error("Missing application root");

const page = createPage(newId(), newId());

createRoot(root).render(
  <StrictMode>
    <Editor initialPage={page} />
  </StrictMode>,
);
