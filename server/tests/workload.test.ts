import { test } from "node:test";
import assert from "node:assert/strict";
import { temporary } from "./helpers";
import { seedLibrary, openLibrary, verifyCases, replaceMarkdown } from "./workload";

test("the release search fixture distinguishes title, repeated note and both latest editions", async (t) => {
  const root = temporary(t);
  const { owner } = await seedLibrary(root, undefined, 200);
  const db = openLibrary(root, owner);
  t.after(() => db.close());
  verifyCases(db, false);
  db.exec("UPDATE fragments SET source='obsolete' WHERE page='p00027' AND field='worksheet'");
  assert.throws(() => verifyCases(db, false), /wrong search edition/);
  db.exec("UPDATE fragments SET source='first' WHERE page='p00027' AND field='worksheet'");
  await replaceMarkdown(db);
  verifyCases(db, true);
});
