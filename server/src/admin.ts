import { readFile, writeFile } from "node:fs/promises";
import { operatorCommand } from "./repo/cli";
import { recover, snapshot, trustedCheckpoint } from "./repo/backup";
import { objectId } from "./repo/directory";
import { check } from "./repo/contract";
import { RepositoryError } from "../../web/src/repository/protocol";

process.umask(0o077);
async function manage() {
  const [operation, ...args] = process.argv.slice(2);
  if (operation === "operator") return operatorCommand(args);
  const database =
    operation === "restore"
      ? process.env.NOTESENSE_RESTORE_URL
      : process.env.NOTESENSE_DATABASE_URL;
  const history = process.env.NOTESENSE_HISTORY;
  check(database && history && args[0]);
  const settings = { database, history, tenant: objectId(process.env.NOTESENSE_TENANT) };
  if (operation === "backup" && args.length === 1) return snapshot(settings, args[0]);
  if (operation === "checkpoint" && args.length === 1) {
    const state = await trustedCheckpoint(settings);
    await writeFile(args[0], JSON.stringify(state), { flag: "wx", mode: 0o600 });
    return { position: state.position };
  }
  if (operation === "restore" && args.length === 2) {
    check(database !== process.env.NOTESENSE_DATABASE_URL, "forbidden");
    return recover(settings, args[0], JSON.parse(await readFile(args[1]!, "utf8")));
  }
  throw new RepositoryError("invalid");
}
try {
  console.log(JSON.stringify(await manage(), null, 2));
} catch (error) {
  console.error(
    "Operation failed (%s). Inspect current state before retrying.",
    error instanceof RepositoryError ? error.code : "unavailable",
  );
  process.exitCode = 1;
}
