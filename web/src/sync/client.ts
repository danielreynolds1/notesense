import {
  api,
  ServiceError,
  statuses,
  type Account,
  type ErrorCode,
  type SessionInfo,
} from "./protocol";

type Options = {
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  json?: unknown;
  bytes?: Uint8Array;
  binary?: boolean;
  headers?: Record<string, string>;
  signal?: AbortSignal;
};

async function exchange<T>(path: string, options: Options, account?: Account): Promise<T> {
  const headers = new Headers(options.headers);
  if (account) {
    headers.set("X-Owner", account.owner);
    headers.set("X-Context", account.context);
    if (options.method && options.method !== "GET") headers.set("X-CSRF", account.csrf);
  }
  let body: BodyInit | null = null;
  if (options.bytes) {
    body = options.bytes.slice();
    headers.set("Content-Type", "application/octet-stream");
  } else if (options.json !== undefined) {
    body = JSON.stringify(options.json);
    headers.set("Content-Type", "application/json");
  }
  const timeout = AbortSignal.timeout(options.binary || options.bytes ? 90000 : 20000);
  const response = await fetch(api + path, {
    method: options.method ?? "GET",
    headers,
    body,
    credentials: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout,
  });
  if (!response.ok) {
    const problem = (await response.json().catch(() => null)) as { code?: ErrorCode } | null;
    const code = problem?.code;
    throw new ServiceError(
      code && Object.hasOwn(statuses, code) && statuses[code] === response.status
        ? code
        : "unavailable",
    );
  }
  if (response.status === 204) return undefined as T;
  if (options.binary) return new Uint8Array(await response.arrayBuffer()) as T;
  return response.json() as Promise<T>;
}

export const sessionInfo = (signal: AbortSignal) => exchange<SessionInfo>("/session", { signal });
export const beginSignIn = () => exchange<{ location: string }>("/sign-in", { method: "POST" });
export const revoke = (account: Account) =>
  exchange<void>("/sign-out", { method: "POST" }, account);

// A client represents exactly one authentication context. Check both sides of
// the await because a tab can be suspended while another tab changes owner.
export class Client {
  private abort = new AbortController();
  constructor(
    readonly account: Account,
    private allowed: () => boolean,
    private expired: () => void,
  ) {}
  current() {
    return !this.abort.signal.aborted && this.allowed();
  }
  stop() {
    this.abort.abort();
  }
  async request<T>(path: string, options: Options = {}): Promise<T> {
    if (!this.current()) throw new ServiceError("sign_in");
    const signal = options.signal
      ? AbortSignal.any([this.abort.signal, options.signal])
      : this.abort.signal;
    try {
      const result = await exchange<T>(path, { ...options, signal }, this.account);
      if (!this.current()) throw new ServiceError("sign_in");
      return result;
    } catch (error) {
      if (error instanceof ServiceError && error.code === "sign_in" && this.current())
        this.expired();
      throw error;
    }
  }
}
