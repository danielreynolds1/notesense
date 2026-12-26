import { resolve } from "node:path";
import { RepositoryPool } from "./repo/pool";
import { check } from "./repo/contract";

process.umask(0o077);
const [, , data, history, tenant] = process.argv;
if (!data || !history || !tenant || process.argv.length !== 5) {
  console.error("Usage: pnpm run init:repository DATA HISTORY TENANT_ID");
  process.exitCode = 2;
} else {
  try {
    check(resolve(data) !== resolve(history));
    const pool = new RepositoryPool({ root: resolve(data), history: resolve(history), tenant });
    try {
      await pool.read("status");
      console.log("Repository ready. Journal checkpoint", await pool.write("ready"));
    } finally {
      await pool.close();
    }
  } catch {
    console.error(
      "Repository unavailable. Check the tenant, data root, recovery journal and SQLite support.",
    );
    process.exitCode = 1;
  }
}
