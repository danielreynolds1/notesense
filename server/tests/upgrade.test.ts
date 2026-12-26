import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import {
  libraryPath,
  librarySchema,
  migrate,
  openLibrary,
  transaction,
  settings,
} from "../src/database";
import { search } from "../src/search";
import { project } from "../src/projection";
import { readPage } from "../src/pages";
import { publish, signal } from "../src/publication";
import { temporary } from "./helpers";
import { seedPage } from "./pages";
import { write } from "./writes";
import { sketches } from "../../web/tests/fixtures/sketches";

test("upgrade an existing v4 library, preserve editable data and search, then bind the history journal", async (t) => {
  const root = temporary(t),
    owner = randomUUID(),
    epoch = randomUUID();
  const prior = new DatabaseSync(libraryPath(root, owner));
  prior.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON");
  migrate(prior, librarySchema.slice(0, 4));
  prior.prepare("INSERT INTO library(owner,epoch) VALUES(?,?)").run(owner, epoch);
  const { manifest, head } = await seedPage(prior, { page: sketches, title: "Dolphin" });
  const before = readPage(prior, head.id);
  transaction(prior, () => {
    signal(prior, head.id, 1, "create", 1, null);
    project(prior, manifest, before.items);
  });
  prior.close();
  const current = openLibrary(root, owner);
  t.after(() => current.close());
  assert.equal(current.prepare("PRAGMA user_version").get()!.user_version, librarySchema.length);
  assert.ok(settings(current).wal);
  assert.deepEqual(readPage(current, head.id), before);
  assert.equal(search(current, { query: "olph" }).rows[0]?.id, head.id);
  assert.equal(search(current, { query: "Label A" }).rows[0]?.field, "note");
  await publish(current, write(epoch, head.id, head.version, null, "trash"), 2);
  assert.equal(search(current, { query: "olph" }).rows.length, 0);
  assert.equal(current.prepare("SELECT position FROM checkpoint").get()!.position, 1);
});
