import { test } from "node:test";
import assert from "node:assert/strict";
import { isolated } from "./databases";
import { temporary } from "./helpers";
import { seedRepository, openStore, tenant, verifyCases, replaceMarkdown } from "./workload";
test("the release fixture catches a wrong revision and validates the real Markdown correction", async (t) => {
  const { database, drop } = await isolated(),
    history = temporary(t);
  const fixture = await seedRepository(database, history, 200, 32);
  assert.equal(fixture.active, 200);
  const db = await openStore(database, tenant, "write");
  t.after(async () => {
    await db.end();
    await drop();
  });
  await verifyCases(db, false);
  await db.query("UPDATE fragments SET source='wrong' WHERE page='p00027' AND field='report'");
  await assert.rejects(() => verifyCases(db, false), /wrong search/);
  await db.query("UPDATE fragments SET source='first' WHERE page='p00027' AND field='report'");
  await replaceMarkdown(db, history);
  await verifyCases(db, true);
});
