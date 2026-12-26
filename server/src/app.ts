import Fastify from "fastify";
import assets from "@fastify/static";
import { sweep } from "./maintenance";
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
  const now = options.now ?? Date.now;
  let timer: NodeJS.Timeout | undefined;
  let cleaning = false;
  app.addHook("onReady", async () => {
    await sweep(pool, now);
    timer = setInterval(async () => {
      if (cleaning) return;
      cleaning = true;
      try {
        await sweep(pool, now);
      } catch {
        process.emitWarning("Account cleanup failed. Retrying in one minute.");
      } finally {
        cleaning = false;
      }
    }, 60_000).unref();
  });
  app.addHook("onClose", async () => {
    clearInterval(timer);
    await pool.close();
  });
  const guard = authentication(app, pool, options.provider, options.now ?? Date.now);
  app.register(async (scoped) => {
    scoped.addHook("onRequest", guard);
    accountRoutes(scoped, pool);
    routes(scoped, pool, options.now);
  });
  app.get("/api/v1/health", async () => ({ ready: true }));
  app.register(assets, { root: options.webRoot });
  return app;
}
