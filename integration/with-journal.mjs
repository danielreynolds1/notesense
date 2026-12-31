import { execFileSync, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8" }).trim();
const access = randomBytes(10).toString("hex");
const secret = randomBytes(24).toString("hex");
const id = docker(
  "run",
  "--detach",
  "--rm",
  "--publish",
  "127.0.0.1::9000",
  "--env",
  "RUSTFS_ACCESS_KEY=" + access,
  "--env",
  "RUSTFS_SECRET_KEY=" + secret,
  "--env",
  "RUSTFS_CONSOLE_ENABLE=false",
  "rustfs/rustfs:1.1.0",
);
try {
  const endpoint = "http://" + docker("port", id, "9000/tcp");
  for (let n = 0; ; n++) {
    if (n > 150) throw new Error("Disposable object store failed to start");
    try {
      const response = await fetch(endpoint + "/health", { signal: AbortSignal.timeout(1000) });
      if (response.status < 500) break;
    } catch {
      /* Waiting for the listener. */
    }
    await delay(200);
  }
  const child = spawn(process.execPath, process.argv.slice(2), {
    stdio: "inherit",
    env: {
      ...process.env,
      NOTESENSE_JOURNAL_ENDPOINT: endpoint,
      NOTESENSE_JOURNAL_ACCESS: access,
      NOTESENSE_JOURNAL_SECRET: secret,
      NOTESENSE_JOURNAL_BUCKET: "test-" + randomBytes(8).toString("hex"),
      NOTESENSE_TEST_STORE: "1",
    },
  });
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => child.kill(signal));
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
} finally {
  docker("rm", "--force", id);
}
