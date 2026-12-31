// Disposable ingress and synthetic Entra endpoints. This pod has no service
// account, DB passwords, object credentials or production identity material.
import http from "node:http";
import https from "node:https";
import { readFileSync } from "node:fs";
import { directory, tenant } from "./directory.mjs";

const issuer = "https://login.microsoftonline.com/" + tenant + "/v2.0";
const dir = await directory({ issuer, graph: "https://graph.microsoft.com" });
const proxy = (req, res) => {
  const upstream = http.request(
    dir.local + req.url,
    { method: req.method, headers: req.headers },
    (response) => {
      res.writeHead(response.statusCode, response.headers);
      response.pipe(res);
    },
  );
  upstream.on("error", () => res.destroy());
  req.pipe(upstream);
};
https
  .createServer({ key: readFileSync("/tls/tls.key"), cert: readFileSync("/tls/tls.crt") }, proxy)
  .listen(8443);

const expected = process.env.DRILL_KEY;
let last;
http
  .createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const match = url.pathname.match(/^\/(any|notesense-api-[a-z0-9-]+)(\/.*)$/);
      if (req.headers["x-drill-key"] !== expected) {
        res.writeHead(403);
        return res.end();
      }
      delete req.headers["x-drill-key"];
      const json = (obj) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(obj));
      };
      if (url.pathname === "/control") {
        const q = url.searchParams;
        for (const k of ["person", "pageSize", "delayMs", "expires", "renewMs"]) {
          if (q.has(k)) dir.config[k] = k === "person" ? q.get(k) : Number(q.get(k));
        }
        return json({ ...dir.config, last });
      }
      if (url.pathname === "/token")
        return json({ token: await dir.machine(url.searchParams.get("role")) });
      if (url.pathname === "/authorize") {
        req.url = new URL(issuer).pathname + req.url;
        return proxy(req, res);
      }
      if (!match) {
        res.writeHead(404);
        return res.end();
      }
      const target = match[1];
      const path = match[2] + url.search;
      const parts = [];
      for await (const chunk of req) parts.push(chunk);
      const body = Buffer.concat(parts);
      for (let i = 0; i < 100; i++) {
        const headers = { ...req.headers, connection: "close" };
        if (target !== "any") headers["x-drill-target"] = target;
        const response = await new Promise((resolve, reject) => {
          const send = http.request(
            {
              host: process.env.DRILL_SERVICE ?? "notesense.notesense.svc",
              port: 80,
              agent: false,
              path,
              method: req.method,
              headers,
            },
            resolve,
          );
          const connecting = setTimeout(() => send.destroy(), 1500);
          send.on("socket", (socket) => socket.once("connect", () => clearTimeout(connecting)));
          send.on("close", () => clearTimeout(connecting));
          send.setTimeout(50000, () => send.destroy());
          send.on("error", reject);
          send.end(body);
        });
        if (response.statusCode === 421) {
          response.resume();
          continue;
        }
        const pod = response.headers["x-drill-pod"];
        if (!pod || (target !== "any" && target !== pod)) throw new Error("wrong backend");
        last = { pod, status: response.statusCode };
        res.writeHead(response.statusCode, response.headers);
        return response.pipe(res);
      }
      throw new Error("target not selected");
    } catch {
      res.writeHead(502, {
        "cache-control": "private, no-store",
        "content-type": "application/json",
      });
      res.end(JSON.stringify({ code: "transport" }));
    }
  })
  .listen(8080, "127.0.0.1");
