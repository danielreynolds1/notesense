import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import assert from "node:assert/strict";
import { tenant } from "../directory.mjs";

const local = new URL(process.env.DRILL_URL);
assert.equal(local.hostname, "127.0.0.1");
assert.equal(local.protocol, "http:");
const lab = process.env.NS_LAB;
const env = process.env;
assert.equal(resolve(env.KUBECONFIG), resolve(lab, "config"));
const ctx = execFileSync("kubectl", ["config", "current-context"], { encoding: "utf8" }).trim();
assert.match(ctx, /^k3d-ns-[a-z0-9-]+$/);
assert.equal(ctx, "k3d-" + env.K3D_CLUSTER);
const namespace = env.DRILL_NAMESPACE;
assert.ok(["notesense", "notesense-rehearsal"].includes(namespace));
export function kube(...args) {
  return execFileSync("kubectl", ["--context=" + ctx, "-n", namespace, ...args], {
    encoding: "utf8",
    timeout: 150000,
  }).trim();
}
export function pods() {
  return JSON.parse(kube("get", "pods", "-l", "app=notesense-api", "-o", "json"))
    .items.filter(
      (p) =>
        !p.metadata.deletionTimestamp &&
        p.status.conditions?.some((c) => c.type === "Ready" && c.status === "True"),
    )
    .map((p) => p.metadata.name)
    .sort();
}
export const sql = (query, primary = primaryName()) =>
  kube(
    "exec",
    primary,
    "-c",
    "postgres",
    "--",
    "psql",
    "-XAtq",
    "-d",
    "notesense",
    "-v",
    "ON_ERROR_STOP=1",
    "-c",
    query,
  );
export const primaryName = () =>
  kube("get", "cluster", "notesense-pg", "-o", "jsonpath={.status.currentPrimary}");
export const readState = (name) => JSON.parse(readFileSync(join(lab, name + ".json"), "utf8"));
export const saveState = (name, data) =>
  writeFileSync(join(lab, name + ".json"), JSON.stringify(data), { mode: 0o600 });
export async function until(fn, label, ms = 90000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    const result = await fn();
    if (result) return result;
    await wait(350);
  }
  throw new Error("Timed out waiting for " + label);
}

const request = globalThis.fetch;
export const witnessed = new Set();
globalThis.fetch = async (input, options = {}) => {
  const url = new URL(input);
  assert.equal(url.origin, local.origin, "Test traffic must stay on the loopback tunnel");
  const headers = new Headers(options.headers);
  headers.set("x-drill-key", env.DRILL_KEY);
  const response = await request(input, { ...options, headers, redirect: "manual" });
  const target = url.pathname.split("/")[1];
  if (["any"].includes(target) || target.startsWith("notesense-api-")) {
    const actual = response.headers.get("x-drill-pod");
    if (actual) {
      if (target !== "any") assert.equal(actual, target);
      witnessed.add(actual);
    } else assert.equal(response.status, 502, "Missing pod witness");
  }
  return response;
};

const fixture = async (path, params) => {
  const reply = await fetch(local.origin + path + "?" + new URLSearchParams(params));
  assert.equal(reply.status, 200);
  return reply.json();
};
export const control = (params = {}) => fixture("/control", params);
export function testApp(pod = "any") {
  return {
    url: local.origin + "/" + pod,
    origin: "https://notesense.test",
    env,
    dir: {
      machine: async (role) => (await fixture("/token", { role })).token,
      person: (person) => control({ person }),
      authorize: (address) => {
        const url = new URL(address);
        assert.equal(
          url.origin + url.pathname,
          "https://login.microsoftonline.com/" + tenant + "/v2.0/authorize",
        );
        return local.origin + "/authorize" + url.search;
      },
    },
  };
}

export function protectedDataAbsent(payload) {
  assert.doesNotMatch(payload, /Venturi|Dolphin|R-0037|calibration|observations/i);
}
// Hold an identified PostgreSQL lock until the test releases it or the
// primary exits. The wait condition proves the submitted request reached SQL.
export async function blocker(reads = false) {
  const { spawn } = await import("node:child_process");
  const { once } = await import("node:events");
  const { randomUUID } = await import("node:crypto");
  const name = "drill-" + randomUUID();
  const lock = reads
    ? "LOCK TABLE layers IN ACCESS EXCLUSIVE MODE"
    : "SELECT singleton FROM repository FOR UPDATE";
  const child = spawn(
    "kubectl",
    [
      "--context=" + ctx,
      "-n",
      "notesense",
      "exec",
      primaryName(),
      "-c",
      "postgres",
      "--",
      "psql",
      "-XAtq",
      "-d",
      "notesense",
      "-v",
      "ON_ERROR_STOP=1",
      "-c",
      "SET application_name='" + name + "'; BEGIN; " + lock + "; SELECT pg_sleep(120); ROLLBACK",
    ],
    { stdio: "ignore" },
  );
  const closed = once(child, "exit");
  const predicate = "application_name='" + name + "' AND datname='notesense'";
  await until(
    () =>
      sql(
        "SELECT count(*) FROM pg_stat_activity WHERE " + predicate + " AND wait_event='PgSleep'",
      ) === "1",
    "SQL barrier",
    15000,
  );
  const blocked = () =>
    until(
      () =>
        sql(
          "SELECT count(*) FROM pg_stat_activity WHERE application_name='notesense' AND wait_event_type='Lock'",
        ) !== "0",
      "queued operation",
      12000,
    );
  return {
    blocked,
    release: async () => {
      sql("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE " + predicate);
      await closed;
    },
    closed,
  };
}
