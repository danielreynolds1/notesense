import { recover, snapshot } from "./snapshot";

process.umask(0o077);
const [operation, ...args] = process.argv.slice(2);
try {
  if (operation === "backup" && args.length === 2) console.log(await snapshot(args[0]!, args[1]!));
  else if (operation === "restore" && args.length === 3)
    console.log(await recover(args[0]!, args[1]!, args[2]!));
  else {
    console.error(
      "Usage\n  pnpm run backup DATA SNAPSHOT\n  pnpm run restore SNAPSHOT HISTORY NEW_DATA",
    );
    process.exitCode = 2;
  }
} catch (error) {
  const code = error instanceof Error && "code" in error ? error.code : "verification";
  console.error("Operation failed (%s). No destination was published.", code);
  process.exitCode = 1;
}
