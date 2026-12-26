import { environment } from "./auth";
import { resolve } from "node:path";
import { createServer } from "./app";

process.umask(0o077);
const app = createServer({
  provider: environment(process.env),
  webRoot: resolve("../web/dist"),
  data: resolve(process.env.NOTESENSE_DATA ?? "data"),
  readOnly: process.env.NOTESENSE_READ_ONLY === "1",
  workers: Number(process.env.NOTESENSE_WORKERS ?? 4),
});
try {
  await app.listen({ host: "127.0.0.1", port: Number(process.env.PORT ?? 3000) });
} catch (error) {
  await app.close();
  throw error;
}
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void app.close());
