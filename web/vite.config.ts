import { copyFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const api = process.env.NOTESENSE_API_URL;

export default defineConfig({
  server: api ? { proxy: { "/api/v2": api } } : {},
  plugins: [
    react(),
    !!api && {
      name: "notesense-connected-editor",
      apply: "serve",
      transformIndexHtml() {
        return [{ tag: "meta", attrs: { name: "notesense-service", content: "v2" } }];
      },
    },
    tailwindcss(),
    {
      name: "notesense-offline-files",
      apply: "build",
      writeBundle({ dir }, bundle) {
        if (!dir || !bundle["index.html"]) return;
        const assets = Object.keys(bundle)
          .filter((file) => file.startsWith("assets/") && !file.endsWith(".map"))
          .sort();
        copyFileSync(
          fileURLToPath(new URL("./offline.js", import.meta.url)),
          join(dir, "offline.js"),
        );
        writeFileSync(join(dir, "shell.json"), JSON.stringify(assets));
      },
    },
  ],
  // The browser export uses a detached DOM element. Resolve the package's
  // pure table implementation for the Markdown worker in dev and production.
  resolve: {
    alias: {
      "decode-named-character-reference": fileURLToPath(
        import.meta.resolve("decode-named-character-reference"),
      ),
    },
  },
  build: {
    rolldownOptions: {
      output: {
        // Cache the text engine separately while keeping first-tap focus synchronous.
        codeSplitting: {
          groups: [
            { name: "rich-text", test: /\/node_modules\/(?:prosemirror-[^/]+|dompurify)\// },
          ],
        },
      },
    },
  },
});
