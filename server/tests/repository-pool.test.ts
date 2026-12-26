import test from "node:test";
import assert from "node:assert/strict";
import { RepositoryPool } from "../src/repo/pool";
import { temporary } from "./helpers";

test("reader pressure is bounded separately from writer capacity", async (t) => {
  const settings = { root: temporary(t), tenant: "tenant", history: temporary(t) };
  const pool = new RepositoryPool(settings, 2);
  try {
    const waiting = Promise.allSettled(Array.from({ length: 135 }, () => pool.read("status")));
    assert.equal(await pool.write("ready"), 0);
    const results = await waiting;
    assert.equal(
      results.filter((r) => r.status === "rejected" && r.reason.code === "busy").length,
      6,
    );
    assert.deepEqual(await pool.read("status"), { epoch: pool.epoch, queryOnly: true });
    const writes = await Promise.allSettled(Array.from({ length: 27 }, () => pool.write("ready")));
    assert.equal(
      writes.filter((r) => r.status === "rejected" && r.reason.code === "busy").length,
      2,
    );
  } finally {
    await pool.close();
  }
  const reader = new RepositoryPool({ ...settings, readOnly: true });
  try {
    assert((await reader.read("status")).queryOnly);
    await assert.rejects(reader.write("ready"), { code: "unavailable" });
  } finally {
    await reader.close();
  }
});
