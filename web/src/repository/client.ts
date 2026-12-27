import {
  api,
  errors,
  RepositoryError,
  type Session,
  type Access,
  type ErrorCode,
  type FileRef,
} from "./protocol";

async function read(path: string, signal: AbortSignal, body?: unknown, session?: Session) {
  const response = await fetch(api + path, {
    method: body === undefined ? "GET" : "POST",
    cache: "no-store",
    credentials: "same-origin",
    mode: "same-origin",
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]),
    ...(body !== undefined && { body: JSON.stringify(body) }),
    headers: {
      ...(body !== undefined && { "content-type": "application/json" }),
      ...(session && {
        "x-context": session.context,
        ...(body !== undefined && { "x-csrf": session.csrf }),
      }),
    },
  });
  signal.throwIfAborted();
  if (!response.ok) {
    const result = await response.json().catch(() => null);
    const code: ErrorCode = result?.code;
    throw new RepositoryError(
      Object.hasOwn(errors, code) && errors[code] === response.status ? code : "unavailable",
    );
  }
  return response;
}
export async function access(signal: AbortSignal): Promise<Access> {
  return (await read("/session", signal)).json();
}
export async function signIn(signal: AbortSignal): Promise<string> {
  const result = await (await read("/sign-in", signal, {})).json();
  return result.location;
}

export class Client {
  private readonly life = new AbortController();
  constructor(readonly session: Session) {}
  close() {
    this.life.abort();
  }
  get current() {
    return !this.life.signal.aborted;
  }
  async json<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const scope = signal ? AbortSignal.any([this.life.signal, signal]) : this.life.signal;
    const response = await read(path, scope, body, this.session);
    const result = response.status === 204 ? undefined : await response.json();
    scope.throwIfAborted();
    return result;
  }
  async bytes(path: string, file: FileRef, signal: AbortSignal) {
    const scope = AbortSignal.any([this.life.signal, signal]);
    const response = await read(
      path + "/" + encodeURIComponent(file.id),
      scope,
      undefined,
      this.session,
    );
    const bytes = new Uint8Array(await response.arrayBuffer());
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    scope.throwIfAborted();
    const digest = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
    if (file.bytes !== bytes.length || file.digest !== digest)
      throw new RepositoryError("unavailable");
    return bytes;
  }
}
