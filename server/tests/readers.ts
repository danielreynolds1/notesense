import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { cpus, totalmem } from "node:os";
import { setTimeout as wait } from "node:timers/promises";
import { api, type Outcome } from "../../web/src/repository/protocol";
import { repositoryServer } from "../src/repo/server";
import { one } from "../src/repo/store";
import { directory, login, staff, tenant, dynamics, testGroup } from "./directory";
import { endpoint, report, withRepository } from "./permissions";
import { percentiles } from "./metrics";
import { openStore, seedRepository, verifyCases } from "./workload";

async function profile(database: string, history: string) {
  const fixture = await seedRepository(database, history);
  const dir = await directory();
  try {
    const app = await repositoryServer({ database, history, tenant, provider: dir.provider });
    try {
      const address = await app.listen({ host: "127.0.0.1", port: 0 });
      const users = [];
      for (let i = 0; i < 32; i++) {
        const name = "Engineer" + i;
        staff[name] = randomUUID();
        dir.config.person = name;
        dir.groups[name] = [dynamics, testGroup];
        users.push(await login(app));
      }
      assert.equal(new Set(users.map((u) => u.session.author.id)).size, 32);
      dir.config.person = "Sam";
      const writer = await login(app);
      const db = await openStore(database, tenant, "read");
      try {
        const runs = [];
        let version = "v1",
          total = 0;
        const layer = staff.Sam + "_notes";
        const trials = 100;
        for (const count of [1, 8, 32]) {
          const active = users.slice(0, count);
          await Promise.all(active.map((user) => endpoint(address, user)));
          const samples: Awaited<ReturnType<typeof endpoint>>[] = [],
            writes: number[] = [];
          const start = performance.now();
          let running = true;
          const reads = Promise.all(
            active.map(async (user) => {
              for (let i = 0; i < trials; i++)
                samples.push(await endpoint(address, user, i % 2 ? "Dolphin" : "olph"));
            }),
          ).finally(() => {
            running = false;
          });
          async function edit() {
            while (running) {
              const before = performance.now();
              const mutation = randomUUID(),
                name = "Observations " + ++total;
              const r = await app.inject({
                method: "POST",
                url: api + "/pages/p00001/commits",
                headers: writer.headers,
                cookies: writer.cookies,
                payload: {
                  format: 2,
                  epoch: writer.session.epoch,
                  mutation,
                  edits: [{ kind: "rename", id: layer, name, base: version }],
                },
              });
              assert.equal(r.statusCode, 200);
              const receipt = r.json<Outcome>();
              assert.equal(receipt.mutation, mutation);
              version = receipt.versions[0]![1];
              writes.push(performance.now() - before);
              await wait(10);
            }
          }
          await Promise.all([reads, edit()]);
          const seconds = (performance.now() - start) / 1000;
          assert.equal(samples.length, count * trials);
          const saved = await one(
            db,
            "SELECT name,version FROM layers WHERE page='p00001' AND id=$1",
            layer,
          );
          assert.equal(saved!.name, "Observations " + total);
          assert.equal(saved!.version, version);
          assert.equal(
            (await one(db, "SELECT count(*)::int AS n FROM receipts WHERE actor=$1", staff.Sam))!.n,
            total,
          );
          runs.push({
            count,
            searchesPerSecond: samples.length / seconds,
            ...report(samples),
            writes: percentiles(writes),
          });
        }
        await verifyCases(db, false);
        return {
          hardware: cpus()[0]?.model,
          ram: totalmem(),
          node: process.version,
          fixture,
          runs,
          totalWrites: total,
        };
      } finally {
        await db.end();
      }
    } finally {
      await app.close();
    }
  } finally {
    await dir.close();
  }
}
if (import.meta.main) console.log(JSON.stringify(await withRepository(profile), null, 2));
