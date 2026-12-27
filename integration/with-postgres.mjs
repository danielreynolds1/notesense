// Development only. Run a real PostgreSQL server for this command and
// dispose of the entire private cluster afterwards. Never touch production.
import { mkdtemp, rm, writeFile, chmod, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn, execFileSync } from "node:child_process";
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
  // Exercise VerifyFull with an isolated certificate, including negative trust tests.
  const cert = join(dir, "root.crt"),
    key = join(dir, "server.key");
  const config = join(dir, "openssl.cnf");
  await writeFile(
    config,
    "[req]\nprompt=no\ndistinguished_name=dn\nx509_extensions=ext\n[dn]\nCN=localhost\n[ext]\nsubjectAltName=IP:127.0.0.1,DNS:localhost\nbasicConstraints=critical,CA:TRUE\n",
  );
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "1",
      "-config",
      config,
      "-keyout",
      key,
      "-out",
      cert,
    ],
    { stdio: "ignore" },
  );
  await chmod(key, 0o600);
  process.env.NOTESENSE_TEST_CA = cert;
  const options = {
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
      // Parallel CREATE/DROP DATABASE tests force frequent checkpoints.
      // Keep a window for the disposable streaming standby to catch up.
      ...(process.argv[2]?.endsWith("run-dotnet.mjs") ? ["-c", "wal_keep_size=512MB"] : []),
      "-c",
      "jit=off",
      "-c",
      "ssl=on",
      "-c",
      "ssl_cert_file=" + cert,
      "-c",
      "ssl_key_file=" + key,
    ],
    onLog: (msg) => {
      if (process.env.PG_TEST_DEBUG) console.error(msg);
    },
  };
  const db = new Postgres(options);
  let replica;
  const readOnly = Promise.withResolvers();
  try {
    await db.initialise();
    if (process.argv[2]?.endsWith("run-dotnet.mjs")) {
      const socket = createServer().listen(0, "127.0.0.1");
      await once(socket, "listening");
      const standby = socket.address().port;
      socket.close();
      const directory = join(dir, "replica");
      await cp(options.databaseDir, directory, { recursive: true });
      await chmod(directory, 0o700);
      await writeFile(join(directory, "standby.signal"), "");
      const upstream =
        "host=127.0.0.1 port=" +
        port +
        " sslmode=verify-full sslrootcert=" +
        cert +
        " user=postgres password=" +
        password;
      await writeFile(
        join(directory, "postgresql.auto.conf"),
        "primary_conninfo = '" + upstream + "'\n",
        { mode: 0o600 },
      );
      process.env.NOTESENSE_TEST_STANDBY = String(standby);
      replica = new Postgres({
        ...options,
        databaseDir: directory,
        port: standby,
        onLog(msg) {
          if (msg.includes("ready to accept read-only connections")) readOnly.resolve();
          options.onLog(msg);
        },
      });
    }
    await db.start();
    try {
      if (replica) await Promise.race([replica.start(), readOnly.promise]);
      await run("postgresql://postgres:" + password + "@127.0.0.1:" + port + "/postgres");
    } finally {
      await replica?.stop();
      await db.stop();
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
