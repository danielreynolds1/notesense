import { timingSafeEqual } from "node:crypto";
import { chmodSync, lstatSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { request } from "node:http";
import Fastify from "fastify";
import { errors, RepositoryError, type ErrorCode } from "../../../web/src/repository/protocol";
import { fields, collection, record } from "../../../web/src/storage/validation";
import { check, id, validate } from "./contract";
import { digest } from "./store";
import { prepare, targetFor, type Staged } from "./reports";
import type { RepositoryPool } from "./pool";
import type { Operator, Replacement } from "./operators";

export type OperatorOptions = { socket: string; allowlist: string };
export type Credentials = { tenant: string; id: string; key: string };

export function privateFile(file: string) {
  const st = lstatSync(file);
  check(st.isFile() && !(st.mode & 0o077), "forbidden");
  return JSON.parse(readFileSync(file, "utf8"));
}
function operators(tenant: string, file: string) {
  const list = new Map<string, Operator & { hash: string }>();
  const config = fields(privateFile(file), ["tenant", "operators"]);
  check(config.tenant === tenant, "forbidden");
  for (const value of collection(config.operators)) {
    const raw = fields(value, ["id", "sha256", "publish", "grants"]);
    const actor = id(raw.id),
      hash = raw.sha256;
    check(
      typeof hash === "string" &&
        /^[0-9a-f]{64}$/.test(hash) &&
        !list.has(actor) &&
        typeof raw.publish === "boolean" &&
        typeof raw.grants === "boolean",
    );
    list.set(actor, {
      tenant,
      actor: "operator/" + actor,
      hash,
      publish: raw.publish,
      grants: raw.grants,
    });
  }
  return (credentials: unknown): Operator => {
    const { id: identifier, key, tenant: requested } = fields(credentials, ["id", "key", "tenant"]);
    const entry = list.get(id(identifier));
    check(
      entry &&
        requested === tenant &&
        typeof key === "string" &&
        key.length >= 32 &&
        timingSafeEqual(Buffer.from(entry.hash), Buffer.from(digest(key))),
      "forbidden",
    );
    const { actor, publish, grants } = entry;
    return { actor, tenant, publish, grants };
  };
}
export async function openSocket(pool: RepositoryPool, options: OperatorOptions, ttl = 900000) {
  const { socket, allowlist } = options;
  const directory = lstatSync(dirname(socket));
  check(directory.isDirectory() && !(directory.mode & 0o077), "forbidden");
  const authenticate = operators(pool.settings.tenant, allowlist);
  const local = Fastify({ logger: false, bodyLimit: 128 * 1024 * 1024, requestTimeout: 30000 });
  local.setErrorHandler((e, _req, reply) => {
    const code = e instanceof RepositoryError ? e.code : "invalid";
    return reply.code(errors[code]).send({ code });
  });
  const pending = new Map<string, Staged>();
  const expire = () => {
    for (const [key, value] of pending) if (value.expires <= Date.now()) pending.delete(key);
  };
  const timer = setInterval(expire, Math.min(ttl, 60000)).unref();
  local.addHook("onClose", async () => {
    clearInterval(timer);
    pending.clear();
  });
  local.post("/operator", async (req) => {
    const { credentials, command } = validate(() => fields(req.body, ["credentials", "command"]));
    const who = validate(() => authenticate(credentials));
    const { operation } = validate(() => record(command));
    if (operation === "inspect") {
      const args = validate(() => fields(command, ["operation", "analysis"]));
      return pool.read("inspect", who, id(args.analysis));
    }
    if (operation === "grants") {
      check(who.grants, "forbidden");
      const args = validate(() =>
        fields(command, ["operation", "analysis", "epoch", "mutation", "expected", "groups"]),
      );
      return pool.write("replaceGrants", who, args as Replacement);
    }
    check(who.publish, "forbidden");
    expire();
    if (operation === "stage") {
      const args = validate(() => fields(command, ["operation", "target", "report", "approval"]));
      check(!pool.settings.readOnly && pending.size < 8, "busy");
      const target = validate(() => targetFor(args.target));
      const scope = await pool.read("inspect", who, target.analysis);
      check(
        scope.expected === target.grantVersion &&
          (scope.pages.find((p) => p.id === target.page)?.latest ?? null) === target.head,
        "stale",
      );
      const approval = id(args.approval);
      const staged = await prepare(target, args.report, approval, ttl);
      pending.set(who.actor + "/" + approval, staged);
      return {
        target,
        approval,
        groups: scope.groups,
        warnings: staged.revision.warnings,
        epoch: scope.epoch,
        expires: staged.expires,
      };
    }
    if (operation === "cancel" || operation === "publish") {
      const args = validate(() => fields(command, ["operation", "approval", "epoch", "mutation"]));
      const approval = id(args.approval),
        key = who.actor + "/" + approval;
      const confirmation = { epoch: id(args.epoch), mutation: id(args.mutation), approval };
      if (operation === "cancel") return { cancelled: pending.delete(key) };
      const result = await pool.write("publish", who, confirmation, pending.get(key));
      pending.delete(key);
      return result;
    }
    throw new RepositoryError("forbidden");
  });
  try {
    await local.listen({ path: socket });
    chmodSync(socket, 0o600);
    return local;
  } catch (e) {
    await local.close();
    throw e;
  }
}

// Only the local CLI knows the private key. Neither it nor a role travels
// through the public listener, a URL, or the process command line.
export function sendOperator<T = unknown>(
  socketPath: string,
  credentials: Credentials,
  command: unknown,
) {
  return new Promise<T>((resolve, reject) => {
    const req = request(
      {
        socketPath,
        path: "/operator",
        method: "POST",
        headers: { "content-type": "application/json" },
        agent: false,
        timeout: 60000,
      },
      (res) => {
        let data = "";
        res
          .setEncoding("utf8")
          .on("data", (chunk) => {
            data += chunk;
          })
          .on("error", reject)
          .on("end", () => {
            try {
              const result = JSON.parse(data);
              if (res.statusCode === 200) resolve(result as T);
              else reject(new RepositoryError(result.code as ErrorCode));
            } catch {
              reject(new RepositoryError("unavailable"));
            }
          });
      },
    );
    req.on("timeout", () => req.destroy(new RepositoryError("unavailable"))).on("error", reject);
    req.end(JSON.stringify({ credentials, command }));
  });
}
