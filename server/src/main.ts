import { resolve } from "node:path";
import { createServer } from "./app";

const app = createServer(resolve("../web/dist"));
await app.listen({ host: "127.0.0.1", port: Number(process.env.PORT ?? 3000) });
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void app.close());
