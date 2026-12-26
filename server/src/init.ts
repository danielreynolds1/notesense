import { resolve } from "node:path";
import { openStore, meta } from "./repo/store";
import { reconcile } from "./repo/journal";
import { check } from "./repo/contract";
import { objectId } from "./repo/directory";
process.umask(0o077);
try {
  const {
    NOTESENSE_DATABASE_URL: database,
    NOTESENSE_HISTORY: history,
    NOTESENSE_TENANT,
  } = process.env;
  check(database && history && process.argv.length === 2);
  const db = await openStore(database, objectId(NOTESENSE_TENANT));
  try {
    await reconcile(db, resolve(history));
    console.log("Repository ready. Journal checkpoint", (await meta(db)).position);
  } finally {
    await db.end();
  }
} catch {
  console.error(
    "Repository unavailable. Check the PostgreSQL URL, tenant, recovery journal and pg_trgm support.",
  );
  process.exitCode = 1;
}
