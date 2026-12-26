import Fastify from "fastify";
import assets from "@fastify/static";
import { routes } from "./routes";
import { Pool } from "./pool";
import { accountRoutes, authentication, type Provider } from "./auth";

export type Options = {
  webRoot: string;
  data: string;
  workers?: number;
  provider?: Provider | undefined;
  now?: () => number;
};

export function createServer(options: Options) {
  const app = Fastify({ logger: false, requestTimeout: 30_000 });
  const pool = new Pool(options.data, options.workers);
  app.addHook("onReady", async () => {
    await pool.control("settings");
  });
  app.addHook("onClose", async () => pool.close());
  const guard = authentication(app, pool, options.provider, options.now ?? Date.now);
  app.register(async (scoped) => {
    scoped.addHook("onRequest", guard);
    accountRoutes(scoped, pool);
    routes(scoped, pool, options.now ?? Date.now);
  });
  app.get("/api/v1/health", async () => ({ ready: true }));
  app.register(assets, { root: options.webRoot });
  return app;
}
