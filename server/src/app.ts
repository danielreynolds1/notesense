import Fastify from "fastify";
import assets from "@fastify/static";
import { Pool } from "./pool";

export type Options = { webRoot: string; data: string; workers?: number };

export function createServer(options: Options) {
  const app = Fastify({ logger: false, requestTimeout: 30_000 });
  const pool = new Pool(options.data, options.workers);
  app.addHook("onReady", async () => {
    await pool.control("settings");
  });
  app.addHook("onClose", async () => pool.close());
  app.get("/api/v1/health", async () => ({ ready: true }));
  app.register(assets, { root: options.webRoot });
  return app;
}
