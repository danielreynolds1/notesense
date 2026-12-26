import Fastify from "fastify";
import { existsSync } from "node:fs";
import { join } from "node:path";
import assets from "@fastify/static";
import { connectedShell } from "./shell";
import { sweep } from "./maintenance";
import { routes } from "./routes";
import { Pool } from "./pool";
import { accountRoutes, authentication, type Provider } from "./auth";

export type Options = {
  webRoot: string;
  data: string;
  workers?: number;
  readOnly?: boolean;
  provider?: Provider | undefined;
  now?: () => number;
};

export function createServer(options: Options) {
  if (["INCOMPLETE", "snapshot.json"].some((name) => existsSync(join(options.data, name))))
    throw new Error("Restore and verify a snapshot before serving it");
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
    routes(scoped, pool, options.now, options.readOnly);
  });
  app.get("/api/v1/health", async () => ({ ready: true }));
  if (options.provider) connectedShell(app, options.webRoot);
  app.register(assets, { root: options.webRoot });
  return app;
}
