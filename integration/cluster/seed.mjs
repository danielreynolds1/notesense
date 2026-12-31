import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { checkServerIdentity } from "node:tls";
import pg from "pg";
import { one, profileIndex, seedRows, templates } from "../workload.mjs";

const env = process.env;
assert.equal(env.NS_SEED, "disposable-k3d");
const db = new pg.Client({
  host: "127.0.0.1",
  port: Number(env.NS_PG_PORT),
  user: "ns_setup",
  database: "notesense",
  password: env.NOTESENSE_DATABASE_PASSWORD,
  ssl: {
    ca: readFileSync(env.NS_PG_CA),
    rejectUnauthorized: true,
    checkServerIdentity: (_, cert) => checkServerIdentity("notesense-pg-rw", cert),
  },
});
await db.connect();
try {
  const { epoch, lineage, position } = await one(
    db,
    "SELECT epoch,lineage,position FROM repository",
  );
  assert.equal(epoch, env.NOTESENSE_EPOCH);
  assert.equal(lineage, env.NOTESENSE_LINEAGE);
  assert.equal(position, "0");
  const docs = await templates(env);
  const rebuild = async () => {
    const stdout = execFileSync("uv", ["run", "integration/cluster/seed.py", "rebuild"], {
      encoding: "utf8",
      timeout: 1800000,
    });
    return JSON.parse(stdout.trim().split("\n").at(-1));
  };
  const result = await seedRows(db, docs, 50000, 1024, rebuild);
  console.log(JSON.stringify({ ...result, ...(await profileIndex(db)) }));
} finally {
  await db.end();
}
