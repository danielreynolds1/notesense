// Test-only sidecar. A mismatched target never reaches Kestrel. Retrying a
// fresh TCP connection lets kube-proxy select another pod on the same Service.
import http from "node:http";
import { hostname } from "node:os";

const server = http
  .createServer(async (req, res) => {
    const actual = hostname();
    const target = req.headers["x-drill-target"];
    if (target && target !== actual) {
      req.resume();
      res.writeHead(421, { connection: "close" });
      return res.end();
    }
    const headers = { ...req.headers, connection: "close" };
    delete headers["x-drill-target"];
    const injection = headers["x-drill-injection"];
    delete headers["x-drill-injection"];
    const api = http.request(
      { host: "127.0.0.1", port: 8080, path: req.url, method: req.method, headers, agent: false },
      (reply) => {
        if (injection === "lost" && reply.statusCode === 200) {
          console.log("Withheld committed reply");
          reply.resume();
          return;
        }
        res.writeHead(reply.statusCode, { ...reply.headers, "x-drill-pod": actual });
        reply.pipe(res);
      },
    );
    api.on("error", () => res.destroy());
    res.on("close", () => api.destroy());
    if (injection === "partial") {
      const parts = [];
      for await (const chunk of req) parts.push(chunk);
      api.write(Buffer.concat(parts).subarray(0, 128), () =>
        console.log("Forwarded first 128 bytes"),
      );
    } else req.pipe(api);
  })
  .listen(8081);
process.once("SIGTERM", () => {
  server.close();
  server.closeAllConnections();
});
