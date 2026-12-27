import { RepositoryError } from "../../../web/src/repository/protocol";
import { check } from "./contract";

export type ProviderDirectory = { endpoint: string; timeoutMs?: number };
export type GraphAccess = {
  accessToken: string;
  expiresAt: number;
  renewal?: Promise<void>;
  refresh?: string;
  retryAt?: number;
};
export function objectId(value: unknown) {
  check(
    typeof value === "string" && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(value),
    "unavailable",
  );
  return value.toLowerCase();
}

async function memberships(
  directory: ProviderDirectory,
  access: GraphAccess,
  request: AbortSignal,
) {
  const first = new URL(directory.endpoint);
  const visited = new Set<string>(),
    groups = new Set<string>();
  const signal = AbortSignal.any([request, AbortSignal.timeout(directory.timeoutMs ?? 5000)]);
  let url = first;
  for (;;) {
    check(
      url.origin === first.origin &&
        !url.username &&
        !url.password &&
        !visited.has(url.href) &&
        visited.size < 512,
      "unavailable",
    );
    visited.add(url.href);
    const r = await fetch(url, {
      headers: { authorization: "Bearer " + access.accessToken },
      signal,
      redirect: "error",
    });
    if (!r.ok) {
      await r.body?.cancel();
      if (r.status === 401) throw new RepositoryError("sign_in");
      if (r.status === 429 || r.status === 503) {
        const value = r.headers.get("retry-after");
        const now = Date.now();
        access.retryAt =
          value && /^\d+$/.test(value)
            ? now + Math.max(1, Number(value)) * 1000
            : Math.max(now + 1000, Date.parse(value ?? "") || now);
      }
      throw new RepositoryError("unavailable");
    }
    const response = (await r.json()) as Record<string, unknown>;
    check(Array.isArray(response.value) && !("error" in response), "unavailable");
    for (const entry of response.value) {
      const kind = entry?.["@odata.type"];
      check(typeof kind === "string" && kind.startsWith("#microsoft.graph."), "unavailable");
      if (kind === "#microsoft.graph.group") groups.add(objectId(entry.id));
    }
    if (!Object.hasOwn(response, "@odata.nextLink")) break;
    const next = response["@odata.nextLink"];
    check(typeof next === "string" && next.length > 0, "unavailable");
    url = new URL(next);
  }
  return [...groups].sort();
}

export async function resolveGroups(
  directory: ProviderDirectory,
  access: GraphAccess,
  renew: () => Promise<void>,
  request: AbortSignal,
) {
  async function refresh() {
    access.renewal ??= renew().finally(() => {
      delete access.renewal;
    });
    await access.renewal;
  }
  try {
    check(!access.retryAt || Date.now() >= access.retryAt, "unavailable");
    const expired = Date.now() + 30_000 >= access.expiresAt;
    if (expired) await refresh();
    try {
      return await memberships(directory, access, request);
    } catch (e) {
      if (expired || !(e instanceof RepositoryError) || e.code !== "sign_in") throw e;
      await refresh();
      return await memberships(directory, access, request);
    }
  } catch (e) {
    if (e instanceof RepositoryError) throw e;
    throw new RepositoryError("unavailable");
  }
}
