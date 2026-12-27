import Fastify, { type FastifyInstance } from "fastify";
import assets from "@fastify/static";
import { api } from "../../../web/src/repository/protocol";
import { connectedShell } from "../shell";
import { identity, type Provider } from "./identity";
import { openSocket, type OperatorOptions } from "./socket";
import { RepositoryPool } from "./pool";
import type { Settings } from "./operations";
import { check, id, readRequest, commitRequest, refreshRequest, queryRequest } from "./contract";

type Path = { Params: Record<string, string>; Querystring: Record<string, string> };
function routes(app: FastifyInstance, pool: RepositoryPool) {
  const path = api + "/pages/:page";
  app.post(api + "/search", async (req, reply) => {
    const input = queryRequest(req.body);
    if (!input.query.trim()) return pool.read("list", req.viewer, input.after);
    const cancelled = new Int32Array(new SharedArrayBuffer(4));
    const abort = () => Atomics.store(cancelled, 0, 1);
    if (reply.raw.destroyed) abort();
    reply.raw.once("close", abort);
    try {
      const start = performance.now();
      const { result, queue, database, secondary, used, fallback } = await pool.read(
        "timedSearch",
        req.viewer,
        input,
        cancelled,
        start,
      );
      const spans = {
        directory: req.directoryMs,
        queue,
        database,
        ...(used && { secondary }),
        ...(fallback && { fallback: secondary }),
        service: performance.now() - start + req.directoryMs,
      };
      reply.header(
        "Server-Timing",
        Object.entries(spans)
          .map(([key, duration]) => key + ";dur=" + duration.toFixed(3))
          .join(", "),
      );
      return result;
    } finally {
      reply.raw.off("close", abort);
    }
  });
  app.get<Path>(api + "/pages", (req) => pool.read("list", req.viewer, req.query.after));
  app.get<Path>(api + "/changes", (req) => pool.read("changes", req.viewer, req.query.since));
  app.get<Path>(path, async (req) => {
    const view = await pool.read("pageView", req.viewer, id(req.params.page), req.query.known);
    return view ?? { unchanged: true };
  });
  app.post<Path>(path + "/refresh", async (req) => {
    const { version, layers } = refreshRequest(req.body);
    return (
      (await pool.read("pageView", req.viewer, id(req.params.page), version, layers)) ?? {
        unchanged: true,
      }
    );
  });
  app.get<Path>(path + "/layers/:layer", async (req) => {
    const view = await pool.read("pageView", req.viewer, id(req.params.page));
    const layer = view?.layers.find((l) => l.id === req.params.layer);
    check(layer, "missing");
    return layer;
  });
  app.get<Path>(path + "/revisions/:revision", async (req) => {
    const view = await pool.read("pageView", req.viewer, id(req.params.page));
    const revision = view?.revisions.find((r) => r.id === req.params.revision);
    check(revision, "missing");
    return revision;
  });
  app.post<Path>(path + "/commits", { bodyLimit: 16 * 1024 * 1024 }, (req) =>
    pool.write("annotate", req.viewer, id(req.params.page), commitRequest(req.body)),
  );
  app.post<Path>(path + "/items", (req) =>
    pool.read("readItems", req.viewer, id(req.params.page), readRequest(req.body)),
  );
  app.get<Path>(path + "/revisions/:revision/resources/:asset", async (req, reply) => {
    const { page, revision, asset } = req.params;
    const bytes = await pool.read("readResource", req.viewer, id(page), id(revision), id(asset));
    return reply
      .type("application/octet-stream")
      .header("Content-Disposition", "attachment")
      .send(Buffer.from(bytes));
  });
}
export type ServerOptions = Settings & {
  provider: Provider;
  webRoot?: string;
  workers?: number;
  operator?: OperatorOptions;
};
export async function repositoryServer(options: ServerOptions) {
  const { database, tenant, history, provider, readOnly = false } = options;
  check(provider.tenant === tenant, "forbidden");
  const app = Fastify({ logger: false, requestTimeout: 30_000 });
  const pool = await RepositoryPool.start(
    {
      database,
      tenant,
      history,
      readOnly,
      ...(options.candidates && { candidates: options.candidates }),
    },
    options.workers,
  );
  let operators: FastifyInstance | undefined;
  app.addHook("onReady", async () => {
    if (options.operator) operators = await openSocket(pool, options.operator);
  });
  app.addHook("onClose", async () => {
    await operators?.close();
    await pool.close();
  });
  const guard = identity(app, provider, pool.epoch);
  app.register(async (scoped) => {
    scoped.addHook("onRequest", guard);
    scoped.addHook("onSend", async (req, reply, payload) => {
      if (reply.statusCode < 400 && req.viewer) {
        const { revoked, validUntil } = req.viewer;
        if (Atomics.load(revoked, 0) || validUntil <= Date.now()) {
          reply.code(401).removeHeader("Content-Disposition").type("application/json");
          return JSON.stringify({ code: "sign_in" });
        }
      }
      return payload;
    });
    routes(scoped, pool);
  });
  app.get(api + "/health", async () => ({ ready: true }));
  if (options.webRoot) {
    connectedShell(app, options.webRoot);
    app.register(assets, { root: options.webRoot });
  }
  return app;
}
