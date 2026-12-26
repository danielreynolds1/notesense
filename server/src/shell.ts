import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { FastifyInstance } from "fastify";

function hash(bytes: string | Buffer) {
  return createHash("sha256").update(bytes).digest("base64");
}

// This HTML is identical across accounts. A plain Vite build never asks for
// a session, installs a service worker or opens an account store.
export function connectedShell(app: FastifyInstance, root: string) {
  const html = () =>
    readFileSync(join(root, "index.html"), "utf8").replace(
      "</head>",
      '<meta name="notesense-service" content="v1"></head>',
    );
  for (const path of ["/", "/index.html"])
    app.get(path, async (_req, reply) =>
      reply.header("Cache-Control", "no-cache").type("text/html; charset=utf-8").send(html()),
    );
  app.get("/notesense-sw.js", async (_req, reply) => {
    const assets = JSON.parse(readFileSync(join(root, "shell.json"), "utf8")) as string[];
    if (
      !assets.length ||
      !assets.every((name) => /^assets\/[\w.-]+\.(?:js|css|woff2?|svg|png)$/.test(name))
    )
      throw new Error("Invalid app shell");
    const paths = ["/notesense.svg", "/eraser.svg", ...assets.map((name) => "/" + name)];
    const files = Object.fromEntries([
      ["/", hash(html())],
      ...paths.map((path) => [path, hash(readFileSync(join(root, path)))]),
    ]);
    const script = readFileSync(new URL("../src/offline.js", import.meta.url), "utf8");
    const version = hash(JSON.stringify(files) + script);
    return reply
      .header("Cache-Control", "no-cache")
      .type("text/javascript; charset=utf-8")
      .send("const shell = " + JSON.stringify({ version, files }) + ";\n" + script);
  });
}
