import {
  RepositoryError,
  type Commit,
  type ErrorCode,
  type LayerEdit,
  type Items,
  type Query,
  type Refresh,
} from "../../../web/src/repository/protocol";
import { decodeItem, encodeItem } from "../../../web/src/storage/document";
import { collection, fields, identifier, DocumentError } from "../../../web/src/storage/validation";

export function check(ok: unknown, code: ErrorCode = "invalid"): asserts ok {
  if (!ok) throw new RepositoryError(code);
}
export function validate<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof DocumentError)
      throw new RepositoryError(e.reason === "unsupported" ? "unsupported" : "invalid");
    if (e instanceof SyntaxError || e instanceof RangeError) throw new RepositoryError("invalid");
    throw e;
  }
}
export function id(x: unknown) {
  check(typeof x === "string" && /^[a-zA-Z0-9_-]{1,256}$/.test(x));
  return x;
}
export function name(x: unknown) {
  const label = identifier(x);
  check(label.length <= 512 && Array.from(label).every((c) => c.charCodeAt(0) >= 32));
  return label;
}
function edit(value: unknown): LayerEdit {
  const input = fields(value, ["kind", "id"], ["base", "name", "audience", "remove", "put"]);
  const layer = id(input.id);
  const { kind } = input;
  if (kind === "create") {
    const { audience } = fields(value, ["kind", "id", "name", "audience"]);
    check(audience === "shared" || audience === "private");
    return { kind, id: layer, name: name(input.name), audience };
  }
  const base = id(input.base);
  if (kind === "remove" || kind === "restore") {
    fields(value, ["kind", "id", "base"]);
    return { kind, base, id: layer };
  }
  if (kind === "rename") {
    fields(value, ["kind", "id", "base", "name"]);
    return { kind, base, id: layer, name: name(input.name) };
  }
  check(kind === "items");
  fields(value, ["kind", "id", "base", "put", "remove"]);
  const remove = collection(input.remove).map(id);
  const put = collection(input.put).map((pair): [number, ReturnType<typeof encodeItem>] => {
    const [at, raw] = collection(pair);
    check(
      Array.isArray(pair) &&
        pair.length === 2 &&
        typeof at === "number" &&
        Number.isSafeInteger(at) &&
        at >= 0,
    );
    const item = decodeItem(raw);
    id(item.id);
    return [at, encodeItem(item)];
  });
  check(
    remove.length + put.length > 0 &&
      new Set([...remove, ...put.map(([, item]) => item.id)]).size === remove.length + put.length,
  );
  return { kind, id: layer, base, remove, put };
}
export function commitRequest(body: unknown): Commit {
  return validate(() => {
    const request = fields(body, ["format", "epoch", "mutation", "edits"]);
    check(request.format === 2, "unsupported");
    const edits = collection(request.edits).map(edit);
    check(
      edits.length > 0 &&
        edits.length <= 256 &&
        new Set(edits.map((e) => e.id)).size === edits.length,
    );
    return { format: 2, mutation: id(request.mutation), epoch: id(request.epoch), edits };
  });
}
export function readRequest(body: unknown): Items {
  return validate(() => {
    const q = fields(body, ["items", "version"]);
    const items = collection(q.items).map((pair): [string, string] => {
      const [layer, item] = collection(pair);
      check(Array.isArray(pair) && pair.length === 2);
      return [id(layer), id(item)];
    });
    check(items.length > 0 && items.length <= 4096);
    return { version: id(q.version), items };
  });
}
export function refreshRequest(body: unknown): Refresh {
  return validate(() => {
    const { version, layers } = fields(body, ["version", "layers"]);
    return {
      version: id(version),
      layers: collection(layers).map((entry): [string, string] => {
        const pair = collection(entry);
        check(pair.length === 2);
        return [id(pair[0]), id(pair[1])];
      }),
    };
  });
}
export function queryRequest(body: unknown): Query {
  return validate(() => {
    const { query, after } = fields(body, ["query"], ["after"]);
    check(typeof query === "string" && query.length <= 4096 && !query.includes("\0"));
    if (after === undefined) return { query };
    check(typeof after === "string" && after.length > 0 && after.length <= 2048, "cursor");
    return { query, after };
  });
}
