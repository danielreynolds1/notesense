import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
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
