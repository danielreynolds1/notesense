import { once } from "node:events";
import { createServer, request } from "node:http";
import { setTimeout as wait } from "node:timers/promises";
import { reference } from "./searchTrace.mjs";

// Chromium can overlap CDP latency with server execution. Use a loopback
// relay to spend a real half RTT in each direction, outside the service.
// CDP still applies the bandwidth limits to the actual browser connection.
export async function link() {
  let destination,
    latency = reference.latency;
  const relay = createServer(async (req, res) => {
    const delay = req.url === "/api/v2/search" ? latency / 2 : 0;
    if (delay) await wait(delay);
    if (res.destroyed) return;
    const upstream = request(
      new URL(destination),
      { path: req.url, method: req.method, headers: req.headers },
      async (reply) => {
        reply.on("error", () => res.destroy());
        if (delay) await wait(delay);
        if (res.destroyed) return reply.destroy();
        res.writeHead(reply.statusCode, reply.headers);
        reply.pipe(res);
      },
    );
    upstream.on("error", () => res.destroy());
    res.once("close", () => upstream.destroy());
    req.pipe(upstream);
  });
  relay.listen(0, "127.0.0.1");
  await once(relay, "listening");
  return {
    network(ms = reference.latency) {
      latency = ms;
    },
    connect(address) {
      destination = address;
      return "http://127.0.0.1:" + relay.address().port;
    },
    close() {
      return new Promise((resolve) => {
        relay.close(resolve);
        relay.closeAllConnections();
      });
    },
  };
}
