import type { IncomingHttpHeaders } from "node:http";
import {
  ServiceError,
  type Action,
  type ErrorCode,
  type Publication,
} from "../../web/src/sync/protocol";
import { DocumentError, fields, collection } from "../../web/src/storage/validation";

export function ensure(condition: unknown, code: ErrorCode = "invalid"): asserts condition {
  if (!condition) throw new ServiceError(code);
}

export function token(value: unknown): string {
  ensure(typeof value === "string" && /^[a-zA-Z0-9_-]{1,256}$/.test(value));
  return value;
}

export function validate<T>(read: () => T) {
  try {
    return read();
  } catch (error) {
    if (error instanceof DocumentError)
      throw new ServiceError(error.reason === "unsupported" ? "unsupported" : "invalid");
    if (
      error instanceof RangeError ||
      error instanceof SyntaxError ||
      (error instanceof TypeError &&
        "code" in error &&
        error.code === "ERR_ENCODING_INVALID_ENCODED_DATA")
    )
      throw new ServiceError("invalid");
    throw error;
  }
}

export function publication(
  action: Action,
  page: unknown,
  headers: IncomingHttpHeaders,
  body: unknown,
): Publication {
  const id = token(page);
  const mutation = token(headers["x-mutation"]);
  const epoch = token(headers["x-epoch"]);
  const match = headers["if-match"];
  const fresh = headers["if-none-match"];
  let base = null;
  if (action === "create") ensure(fresh === "*" && match === undefined, "precondition");
  else {
    ensure(
      fresh === undefined && typeof match === "string" && /^"[a-zA-Z0-9_-]{1,256}"$/.test(match),
      "precondition",
    );
    base = match.slice(1, -1);
  }
  const command = { action, id, base, mutation, epoch };
  if (action === "trash" || action === "restore") {
    ensure(body == null);
    return { command, patch: null };
  }
  return validate(() => {
    const patch = fields(body, ["formatVersion", "layers"], ["title", "append", "order"]);
    ensure(patch.formatVersion === 1 || patch.formatVersion === 2, "unsupported");
    collection(patch.layers);
    if (patch.append !== undefined) collection(patch.append);
    if (patch.order !== undefined) collection(patch.order);
    if (action === "create") ensure(patch.title && patch.order);
    // Nested payloads are checked while resolving the result against its base.
    return { command, patch: patch as Publication["patch"] };
  });
}
