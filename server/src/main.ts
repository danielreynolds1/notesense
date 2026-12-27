import { resolve } from "node:path";
import { repositoryServer } from "./repo/server";
import { entra } from "./repo/identity";
import { check } from "./repo/contract";

process.umask(0o077);
async function start() {
  const {
    NOTESENSE_DATABASE_URL: database,
    NOTESENSE_HISTORY: history,
    NOTESENSE_OPERATOR_CONFIG: allowlist,
    NOTESENSE_SOCKET: socket,
  } = process.env;
  const provider = entra(process.env);
  check(database && history && Boolean(allowlist) === Boolean(socket));
  const webRoot = resolve("../web/dist");
  for (const path of [history, allowlist, socket])
    if (path) check(!resolve(path).startsWith(webRoot + "/") && resolve(path) !== webRoot);
  const app = await repositoryServer({
    provider,
    database,
    tenant: provider.tenant,
    history: resolve(history),
    webRoot,
    ...(allowlist &&
      socket && { operator: { allowlist: resolve(allowlist), socket: resolve(socket) } }),
    readOnly: process.env.NOTESENSE_READ_ONLY === "1",
    workers: Number(process.env.NOTESENSE_CONNECTIONS ?? 5),
  });
  try {
    await app.listen({ host: "127.0.0.1", port: Number(process.env.PORT ?? 3000) });
  } catch (e) {
    await app.close();
    throw e;
  }
  for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void app.close());
}
start().catch(() => {
  console.error(
    "Service unavailable. Check PostgreSQL, journal, identity and listener configuration.",
  );
  process.exitCode = 1;
});
