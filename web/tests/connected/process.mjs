import { fork } from "node:child_process";
import { once } from "node:events";
import { fileURLToPath } from "node:url";

// Keep the issuer and test controls in the parent. Only HTTP crosses the
// service boundary after startup. Never leave a child on failed setup.
export async function startProcess(issuer, options, transport = (url) => url) {
  const child = fork(fileURLToPath(new URL("./legacy-service.mjs", import.meta.url)), [], {
    execArgv: [],
    silent: true,
  });
  let diagnostic = "";
  child.stderr.on("data", (data) => (diagnostic = (diagnostic + data).slice(-1024)));
  child.stdout.resume();
  const exited = once(child, "exit");
  async function close() {
    if (child.connected) child.send({ operation: "stop" });
    const timer = setTimeout(() => child.kill("SIGKILL"), 5000);
    try {
      await exited;
    } finally {
      clearTimeout(timer);
    }
  }
  async function exchange(message) {
    child.send(message);
    const response = once(child, "message", { signal: AbortSignal.timeout(30000) });
    const reply = await Promise.race([response, exited.then(() => null)]);
    if (!reply) throw new Error("Service exited before startup " + diagnostic);
    return reply[0];
  }
  try {
    const { address } = await exchange({ operation: "start", issuer, options });
    const origin = transport(address);
    await exchange({ operation: "origin", origin });
    if (!(await fetch(origin + "/api/v2/health")).ok) throw new Error("Startup check failed");
    return { url: origin, close };
  } catch (error) {
    await close();
    throw error;
  }
}
