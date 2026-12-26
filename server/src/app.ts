import Fastify from "fastify";
import assets from "@fastify/static";

export function createServer(webRoot: string) {
  const app = Fastify({ logger: false, requestTimeout: 30_000 });
  app.get("/api/v1/health", async () => ({ ready: true }));
  app.register(assets, { root: webRoot });
  return app;
}
