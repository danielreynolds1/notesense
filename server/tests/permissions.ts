import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { isolated } from "./databases";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
import { api, type Listing, type Hit } from "../../web/src/repository/protocol";
import { repositoryServer } from "../src/repo/server";
import { directory, login, tenant } from "./directory";
import { addDenied, openStore, seedRepository, verifyHits } from "./workload";
import { percentiles } from "./metrics";

export async function withRepository<T>(run: (database: string, history: string) => Promise<T>) {
  const { database, drop } = await isolated();
  const dir = mkdtempSync(join(tmpdir(), "notesense-bench-"));
  try {
    return await run(database, join(dir, "history"));
  } finally {
    await drop();
    rmSync(dir, { force: true, recursive: true });
  }
}
export async function endpoint(
  address: string,
  user: Awaited<ReturnType<typeof login>>,
  query = "Dolphin",
) {
  const started = performance.now();
  const cookie = Object.entries(user.cookies)
    .map(([key, value]) => key + "=" + value)
    .join("; ");
  const response = await fetch(address + api + "/search", {
    method: "POST",
    headers: { ...user.headers, cookie, "content-type": "application/json" },
    body: JSON.stringify({ query }),
  });
  assert.equal(response.status, 200);
  const rows: Listing<Hit> = await response.json();
  const wall = performance.now() - started;
  verifyHits(rows, false);
  const spans = Object.fromEntries(
    response.headers
      .get("server-timing")!
      .split(", ")
      .map((pair) => {
        const [key, value] = pair.split(";dur=");
        return [key, Number(value)];
      }),
  );
  for (const name of ["directory", "database", "queue", "service"])
    assert(Number.isFinite(spans[name]));
  return {
    wall,
    directory: spans.directory as number,
    database: spans.database as number,
    queue: spans.queue as number,
    service: spans.service as number,
  };
}
export function report(samples: Awaited<ReturnType<typeof endpoint>>[]) {
  return Object.fromEntries(
    (["wall", "directory", "queue", "database", "service"] as const).map((key) => [
      key,
      percentiles(samples.map((s) => s[key])),
    ]),
  );
}
export async function profileDirectory(database: string, history: string) {
  const dir = await directory();
  try {
    const app = await repositoryServer({ database, history, tenant, provider: dir.provider });
    try {
      const address = await app.listen({ host: "127.0.0.1", port: 0 });
      dir.config.person = "Both";
      const user = await login(app);
      const cold = await endpoint(address, user);
      const runs = [];
      for (const denied of [4, 1024]) {
        if (denied > 4) {
          const db = await openStore(database, tenant, "write");
          try {
            await addDenied(db, 4, denied);
          } finally {
            await db.end();
          }
        }
        for (const pages of [1, 2]) {
          dir.config.pageSize = pages === 1 ? 100 : 2;
          for (const delayMs of [0, 25, 50, 100]) {
            dir.config.delayMs = delayMs;
            await endpoint(address, user);
            const samples = [];
            const before = dir.config.lookups;
            for (let n = 0; n < 12; n++)
              samples.push(await endpoint(address, user, n % 2 ? "olph" : "Dolphin"));
            assert.equal(dir.config.lookups - before, samples.length * pages);
            runs.push({ denied, pages, delayMs, ...report(samples) });
          }
        }
      }
      return { cold, runs };
    } finally {
      await app.close();
    }
  } finally {
    await dir.close();
  }
}
if (import.meta.main && process.argv[1]?.endsWith("/permissions.js")) {
  await withRepository(async (database, history) => {
    const fixture = await seedRepository(database, history, 50000, 4);
    console.log(
      JSON.stringify({ fixture, ...(await profileDirectory(database, history)) }, null, 2),
    );
  });
}
