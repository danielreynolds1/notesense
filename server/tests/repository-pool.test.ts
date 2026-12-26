import test from "node:test";
import assert from "node:assert/strict";
import { RepositoryPool } from "../src/repo/pool";
import { openStore } from "../src/repo/store";
import { isolated } from "./databases";
import { temporary } from "./helpers";

test("PostgreSQL reader pressure is bounded separately from writer capacity", async (t) => {
  const { database, drop } = await isolated();
  const settings = { database, tenant: "tenant", history: temporary(t) };
  await (await openStore(database, settings.tenant)).end();
  const pool = await RepositoryPool.start(settings, 2);
  try {
    const waiting = Promise.allSettled(Array.from({ length: 135 }, () => pool.read("status")));
    assert.equal(await pool.write("ready"), 0);
    assert.equal(
      (await waiting).filter((r) => r.status === "rejected" && r.reason.code === "busy").length,
      6,
    );
    assert.deepEqual(await pool.read("status"), { epoch: pool.epoch, queryOnly: true });
    const results = await Promise.allSettled(Array.from({ length: 27 }, () => pool.write("ready")));
    assert.equal(
      results.filter((r) => r.status === "rejected" && r.reason.code === "busy").length,
      2,
    );
  } finally {
    await pool.close();
  }
  const reader = await RepositoryPool.start({ ...settings, readOnly: true });
  try {
    assert((await reader.read("status")).queryOnly);
    await assert.rejects(reader.write("ready"), { code: "unavailable" });
  } finally {
    await reader.close();
    await drop();
  }
});
