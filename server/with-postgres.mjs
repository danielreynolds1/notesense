// Development only. Run a real PostgreSQL server for this command and
// dispose of the entire private cluster afterwards. Never touch production.
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { randomBytes } from "node:crypto";

async function run(url) {
  const child = spawn(process.execPath, process.argv.slice(2), {
    stdio: "inherit",
    env: { ...process.env, NOTESENSE_TEST_URL: url },
  });
  for (const signal of ["SIGTERM", "SIGINT"]) process.once(signal, () => child.kill(signal));
  const [code] = await once(child, "exit");
  process.exitCode = code ?? 1;
}
if (process.env.NOTESENSE_TEST_URL) await run(process.env.NOTESENSE_TEST_URL);
else {
  const { default: Postgres } = await import("embedded-postgres");
  const socket = createServer().listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  socket.close();
  const password = randomBytes(24).toString("hex"),
    dir = await mkdtemp(join(tmpdir(), "ns-pg-"));
  const db = new Postgres({
    databaseDir: join(dir, "cluster"),
    port,
    user: "postgres",
    password,
    authMethod: "scram-sha-256",
    persistent: true,
    initdbFlags: ["--locale=C", "--encoding=UTF8"],
    postgresFlags: [
      "-h",
      "127.0.0.1",
      "-k",
      dir,
      "-c",
      "shared_buffers=256MB",
      "-c",
      "max_wal_size=2GB",
      "-c",
      "jit=off",
    ],
    onLog: () => {},
  });
  try {
    await db.initialise();
    await db.start();
    try {
      await run("postgresql://postgres:" + password + "@127.0.0.1:" + port + "/postgres");
    } finally {
      await db.stop();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
