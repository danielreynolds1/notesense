import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
