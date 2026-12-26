import type { FastifyInstance } from "fastify";
import { api, chunkBytes, type Upload, type Action } from "../../web/src/sync/protocol";
import { fields, collection, identifier } from "../../web/src/storage/validation";
import { ensure, token, validate, publication } from "./contract";
import type { Pool } from "./pool";

type Params = Record<string, string>;
type Call = { Params: Params; Querystring: Params };

export function routes(app: FastifyInstance, pool: Pool, clock?: () => number, readOnly = false) {
  const now = clock ?? Date.now;
  app.post(api + "/search", async (req, reply) => {
    const input = validate(() => {
      const { query, after } = fields(req.body, ["query"], ["after"]);
      ensure(typeof query === "string" && (after === undefined || typeof after === "string"));
      return { query, ...(after !== undefined && { after }) };
    });
    const cancel = new Int32Array(new SharedArrayBuffer(4));
    const stop = () => Atomics.store(cancel, 0, 1);
    reply.raw.once("close", stop);
    try {
      const { result, ms } = await pool.read(req.account.owner, "search", input, cancel);
      reply.header(
        "Server-Timing",
        "sqlite;dur=" +
          ms.toFixed(3) +
          ", service;dur=" +
          (performance.now() - req.accountStart).toFixed(3),
      );
      return result;
    } finally {
      reply.raw.off("close", stop);
    }
  });
  app.get<Call>(api + "/pages", async (req) => {
    const { state = "active", after } = req.query;
    ensure(state === "active" || state === "trash");
    if (state === "trash") await pool.write(req.account.owner, "maintain", now());
    return pool.read(req.account.owner, "list", state, after);
  });
  app.get<Call>(api + "/changes", async (req) => {
    const { after } = req.query;
    ensure(after, "cursor");
    await pool.write(req.account.owner, "maintain", now());
    return pool.read(req.account.owner, "changes", after);
  });
  const methods = { create: "PUT", update: "PATCH", trash: "DELETE", restore: "POST" } as const;
  for (const action of Object.keys(methods) as Action[]) {
    app.route<Call>({
      method: methods[action],
      url: api + "/pages/:id" + (action === "restore" ? "/restore" : ""),
      bodyLimit: 48 * 1024 * 1024,
      handler: async (req, reply) => {
        ensure(!readOnly, "unavailable");
        const request = publication(action, req.params.id, req.headers, req.body);
        const result = await pool.write(req.account.owner, "publish", request, clock?.());
        reply.header("ETag", '"' + result.version + '"');
        return result;
      },
    });
  }
  app.get<Call>(api + "/pages/:id/head", async (req) =>
    pool.read(
      req.account.owner,
      "readHead",
      token(req.params.id),
      req.query.version === undefined ? undefined : token(req.query.version),
    ),
  );
  app.get<Call>(api + "/pages/:id/availability", async (req) =>
    pool.read(req.account.owner, "availability", token(req.params.id)),
  );
  app.get<Call>(api + "/pages/:id", async (req, reply) => {
    const version = req.query.version === undefined ? undefined : token(req.query.version);
    const page = await pool.read(
      req.account.owner,
      "readPage",
      token(req.params.id),
      version,
      req.query.manifest === "1",
    );
    reply.header("ETag", '"' + page.head.version + '"');
    return page;
  });
  app.post<Call>(api + "/pages/:id/items", async (req) => {
    const request = validate(() => {
      const body = fields(req.body, ["version", "items"]);
      const items = collection(body.items);
      ensure(items.length > 0 && items.length <= 4096);
      return {
        version: token(body.version),
        items: items.map((pair): [string, string] => {
          const tuple = collection(pair);
          ensure(tuple.length === 2);
          return [identifier(tuple[0]), identifier(tuple[1])];
        }),
      };
    });
    return pool.read(req.account.owner, "readItems", token(req.params.id), request);
  });
  app.get<Call>(api + "/pages/:id/objects/:object", async (req, reply) => {
    const bytes = await pool.read(
      req.account.owner,
      "readObject",
      token(req.params.id),
      token(req.query.version),
      token(req.params.object),
    );
    return reply
      .type("application/octet-stream")
      .header("Content-Disposition", "attachment")
      .send(Buffer.from(bytes));
  });
  app.addContentTypeParser(
    "application/octet-stream",
    { parseAs: "buffer", bodyLimit: chunkBytes },
    (_request, body, done) => done(null, body),
  );
  app.put<Call>(api + "/uploads/:id/parts/:n", { bodyLimit: chunkBytes }, async (req) => {
    ensure(!readOnly, "unavailable");
    ensure(req.body instanceof Uint8Array);
    const { page, edition, bytes, digest, kind } = req.query;
    ensure(kind === "source" || kind === "layout" || kind === "image");
    const upload: Upload = {
      id: token(req.params.id),
      page: token(page),
      edition: token(edition),
      bytes: Number(bytes),
      digest: token(digest),
      kind,
    };
    return pool.write(req.account.owner, "stage", upload, Number(req.params.n), req.body, now());
  });
  app.get<Call>(api + "/uploads/:id", async (req) =>
    pool.read(
      req.account.owner,
      "progress",
      token(req.params.id),
      token(req.query.page),
      token(req.query.edition),
      now(),
    ),
  );
}
