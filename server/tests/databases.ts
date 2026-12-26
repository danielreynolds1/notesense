import { randomUUID } from "node:crypto";
import pg from "pg";

// The explicit test endpoint has CREATEDB. Every test gets a new, randomly
// named database. Never run a test against the application configuration.
export async function isolated() {
  const url = new URL(process.env.NOTESENSE_TEST_URL!);
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  const name = "ns_" + randomUUID().replaceAll("-", "");
  try {
    await admin.query("CREATE DATABASE " + name + " TEMPLATE template0 ENCODING 'UTF8'");
  } catch (e) {
    await admin.end();
    throw e;
  }
  url.pathname = "/" + name;
  const drop = async () => {
    try {
      await admin.query("DROP DATABASE " + name + " WITH (FORCE)");
    } finally {
      await admin.end();
    }
  };
  return { database: url.href, drop };
}
