import { spawn, execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { audience, client, directory, tenant } from "./directory.mjs";
import { isolated } from "./databases.mjs";

const backend = fileURLToPath(new URL("../backend/", import.meta.url));
const build = process.env.NOTESENSE_TEST_BUILD ?? "Debug";
export const assembly = (name) =>
  resolve(
    backend,
    name === "Benchmark" ? "benchmarks" : "src",
    name,
    "bin",
    build,
    "net11.0",
    "NoteSense." + name + ".dll",
  );
export async function address() {
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return "http://127.0.0.1:" + port;
}

export function connection(database) {
  const db = new URL(database);
  if (db.hostname !== "127.0.0.1" || !/^\/ns_[a-f0-9]{32}$/.test(db.pathname))
    throw new Error("Unsafe test database");
  const ca = process.env.NOTESENSE_TEST_CA;
  return [
    "Host=" + db.hostname,
    "Port=" + db.port,
    "Username=" + db.username,
    "Password=" + db.password,
    "Database=" + db.pathname.slice(1),
    ca ? "SSL Mode=VerifyFull;Root Certificate=" + ca : "SSL Mode=Disable",
  ].join(";");
}

export async function certificate(root) {
  execFileSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-days",
      "2",
      "-subj",
      "/CN=notesense-test",
      "-keyout",
      "key.pem",
      "-out",
      "cert.pem",
    ],
    { cwd: root, stdio: "ignore" },
  );
  const bundle = join(root, "protection.pem");
  await writeFile(
    bundle,
    Buffer.concat(await Promise.all(["key.pem", "cert.pem"].map((p) => readFile(join(root, p))))),
    { mode: 0o600 },
  );
  return bundle;
}

export async function job(env, ...args) {
  const child = spawn("dotnet", [assembly("Maintenance.Cli"), ...args], {
    env: { ...process.env, ...env },
  });
  let out = "",
    error = "";
  child.stdout.on("data", (data) => (out += data));
  child.stderr.on("data", (data) => (error += data));
  if ((await once(child, "close"))[0] !== 0)
    throw new Error("Maintenance failed " + error.slice(-512));
  return JSON.parse(out);
}

export async function start(name, env, url = undefined) {
  url ??= await address();
  const child = spawn("dotnet", [assembly(name)], {
    cwd: backend,
    env: {
      ...(name === "Converter.Cli"
        ? Object.fromEntries(
            Object.entries(process.env).filter(([k]) => !k.startsWith("NOTESENSE_")),
          )
        : process.env),
      ...env,
      ASPNETCORE_URLS: url,
      DOTNET_ENVIRONMENT: "Production",
    },
  });
  const exited = once(child, "exit");
  let logs = "";
  const record = (data) => (logs = (logs + data).slice(-16384));
  child.stdout.on("data", record);
  child.stderr.on("data", record);
  async function close() {
    if (child.exitCode === null && !child.signalCode) child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 6000);
    try {
      await exited;
    } finally {
      clearTimeout(timer);
    }
  }
  try {
    const deadline = Date.now() + 30000;
    while (Date.now() < deadline && child.exitCode === null && !child.signalCode) {
      try {
        const response = await fetch(url + (name === "Converter.Cli" ? "/live" : "/api/v2/health"), {
          signal: AbortSignal.timeout(1500),
        });
        await response.text();
        if (response.ok)
          return {
            url,
            child,
            close,
            get logs() {
              return logs;
            },
          };
      } catch {
        /* The listening socket is not ready yet. */
      }
      await wait(75);
    }
    throw new Error(name + " did not start " + logs.slice(-1450));
  } catch (error) {
    await close();
    throw error;
  }
}

export async function service(t, overrides = {}, { seed, transport } = {}) {
  const cleanup = [];
  t.after(async () => {
    for (const stop of cleanup.reverse()) await stop();
  });
  const root = await mkdtemp(join(tmpdir(), "ns-app-"));
  cleanup.push(() => rm(root, { recursive: true, force: true }));
  const { database, drop } = await isolated();
  cleanup.push(drop);
  const dir = await directory();
  cleanup.push(dir.close);
  const target = await address();
  const url = transport ? transport(target) : target;
  const env = {
    NOTESENSE_DATABASE: connection(database),
    NOTESENSE_DEVELOPMENT: "1",
    NOTESENSE_TENANT: tenant,
    NOTESENSE_LINEAGE: randomUUID(),
    NOTESENSE_EPOCH: randomUUID(),
    NOTESENSE_PROTECTION_PEM: await certificate(root),
    NOTESENSE_JOURNAL_PREFIX: randomUUID(),
    NOTESENSE_CLIENT_ID: client,
    NOTESENSE_CLIENT_SECRET: "integration-secret",
    NOTESENSE_AUDIENCE: audience,
    NOTESENSE_TEST_ISSUER: dir.address,
    NOTESENSE_ORIGIN: url,
    ...overrides,
  };
  if (!env.NOTESENSE_CONVERTER_URL) {
    env.NOTESENSE_CONVERTER_SECRET = randomUUID();
    const converter = await start("Converter.Cli", {
      NOTESENSE_CONVERTER_SECRET: env.NOTESENSE_CONVERTER_SECRET,
      NOTESENSE_CONVERSION_SLOTS: "3",
    });
    cleanup.push(converter.close);
    env.NOTESENSE_CONVERTER_URL = converter.url;
  }
  await job(env, "setup");
  const launch = async (target, extra) => {
    const process = await start(
      extra?.NOTESENSE_BENCHMARK_ENDPOINT ? "Benchmark" : "Api",
      { ...env, ...extra },
      target,
    );
    cleanup.push(process.close);
    return process;
  };
  const setup = seed ? await seed(database, env) : undefined;
  const first = await launch(target);
  return {
    setup,
    database,
    dir,
    env,
    root,
    first,
    launch,
    url,
    after: (stop) => cleanup.push(stop),
  };
}
