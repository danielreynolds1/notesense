// A disposable, synthetic-data-only secondary index for the release comparison.
// Never accept a URL, connect to an existing cluster or expose this in production.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";
import { renameSync } from "node:fs";
import { atomic, meta, one, rows } from "./workload.mjs";

async function reservePort() {
  const listener = createServer().listen(0, "127.0.0.1");
  await once(listener, "listening");
  const address = listener.address();
  assert(address && typeof address !== "string");
  listener.close();
  await once(listener, "close");
  return address.port;
}
export async function elasticsearch() {
  const home = process.env.NOTESENSE_ELASTICSEARCH_HOME;
  assert(
    home,
    "Set NOTESENSE_ELASTICSEARCH_HOME to a clean extracted Elasticsearch 9.6.0 distribution",
  );
  const port = await reservePort();
  const dir = mkdtempSync(join(tmpdir(), "ns-elastic-"));
  const cluster = "notesense-" + randomUUID();
  const root = "http://127.0.0.1:" + port;
  const started = performance.now();
  let stop = async () => {};
  try {
    for (const path of ["jvm.options", "log4j2.properties"])
      copyFileSync(join(home, "config", path), join(dir, path));
    mkdirSync(join(dir, "jvm.options.d"));
    writeFileSync(join(dir, "elasticsearch.yml"), "");
    const processES = spawn(
      join(home, "bin/elasticsearch"),
      [
        "-Ediscovery.type=single-node",
        "-Ecluster.name=" + cluster,
        "-Enetwork.host=127.0.0.1",
        "-Ehttp.port=" + port,
        "-Etransport.port=0",
        "-Expack.security.enabled=false",
        "-Expack.ml.enabled=false",
        "-Eingest.geoip.downloader.enabled=false",
        "-Epath.data=" + join(dir, "data"),
        "-Epath.logs=" + join(dir, "logs"),
      ],
      {
        cwd: dir,
        env: {
          PATH: process.env.PATH,
          HOME: dir,
          TMPDIR: dir,
          ES_PATH_CONF: dir,
          ES_JAVA_OPTS: "-Xms1g -Xmx1g",
        },
      },
    );
    let log = "";
    const capture = (chunk) => {
      log = (log + chunk.toString()).slice(-4000);
    };
    processES.stdout.on("data", capture);
    processES.stderr.on("data", capture);
    const exited = new Promise((resolve) => {
      processES.once("error", (e) => {
        log += e.message;
        resolve();
      });
      processES.once("close", () => resolve());
    });
    stop = async () => {
      processES.kill("SIGTERM");
      const timer = setTimeout(() => processES.kill("SIGKILL"), 90000);
      try {
        await exited;
      } finally {
        clearTimeout(timer);
      }
    };
    const request = async (path, body, method = body ? "POST" : "GET", timeout = 60000) => {
      const response = await fetch(root + path, {
        method,
        signal: AbortSignal.timeout(timeout),
        ...(body && {
          headers: {
            "content-type": typeof body === "string" ? "application/x-ndjson" : "application/json",
          },
          body: typeof body === "string" ? body : JSON.stringify(body),
        }),
      });
      if (!response.ok)
        throw new Error(path + " " + response.status + " " + (await response.text()).slice(0, 600));
      return await response.json();
    };
    let version = "";
    for (let attempt = 0; attempt < 240; attempt++) {
      const info = await request("/", undefined, "GET", 1000).catch(() => null);
      if (info) {
        assert.equal(info.cluster_name, cluster);
        version = info.version.number;
        assert.equal(version, "9.6.0");
        break;
      }
      if (processES.exitCode !== null || !processES.pid) break;
      await delay(250);
    }
    assert(version, "Elasticsearch startup failed\n" + log);
    assert(!(await request("/_cluster/health?wait_for_status=yellow&timeout=30s")).timed_out);
    return {
      version,
      startMs: performance.now() - started,
      ...index(request, dir, root),
      async close() {
        try {
          await stop();
        } finally {
          rmSync(dir, { recursive: true, force: true });
        }
      },
    };
  } catch (error) {
    await stop();
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

const content = "SELECT page,array_agg(normal ORDER BY field,source,part) AS normal FROM fragments";
function index(request, dir, root) {
  const path = join(dir, "checkpoint.json");
  const mark = (state) => {
    writeFileSync(path + ".tmp", JSON.stringify({ ...state, generation: randomUUID() }));
    renameSync(path + ".tmp", path);
  };
  let ready;
  async function write(batch) {
    const body = batch
      .map(
        ({ page, normal }) =>
          JSON.stringify({ index: { _id: page } }) + "\n" + JSON.stringify({ normal }) + "\n",
      )
      .join("");
    const result = await request("/library/_bulk?filter_path=errors,items.*.error", body);
    assert.equal(result.errors, false, JSON.stringify(result).slice(0, 600));
  }
  // The bench fixture serialises publication. Incremental refresh reads the
  // changed page keys and fragments in the same snapshot as its checkpoint.
  async function sync(db, initial = false) {
    const prior = ready;
    ready = undefined;
    mark({});
    const start = performance.now();
    if (initial)
      await request(
        "/library",
        {
          settings: {
            number_of_shards: 1,
            number_of_replicas: 0,
            refresh_interval: "-1",
            "index.queries.cache.enabled": false,
            analysis: {
              tokenizer: { triples: { type: "ngram", min_gram: 3, max_gram: 3 } },
              analyzer: { triples: { type: "custom", tokenizer: "triples" } },
            },
          },
          mappings: {
            _source: { enabled: false },
            dynamic: "strict",
            properties: {
              normal: { type: "wildcard", copy_to: "grams" },
              grams: { type: "text", analyzer: "triples", index_options: "docs", norms: false },
            },
          },
        },
        "PUT",
      );
    let indexed = 0;
    const checkpoint = await atomic(
      db,
      async () => {
        const state = await meta(db);
        const sequence = String(
          (await one(db, "SELECT coalesce(max(sequence),0) AS n FROM events")).n,
        );
        if (initial) {
          await db.query(
            "DECLARE batch NO SCROLL CURSOR FOR " + content + " GROUP BY page ORDER BY page",
          );
          for (;;) {
            const records = await rows(db, "FETCH 500 FROM batch");
            if (!records.length) break;
            await write(records);
            indexed += records.length;
          }
        } else {
          assert(
            prior && prior.state.epoch === state.epoch && prior.state.lineage === state.lineage,
          );
          const records = await rows(
            db,
            content + " WHERE page IN (SELECT page FROM events WHERE sequence>$1) GROUP BY page",
            prior.sequence,
          );
          if (records.length) await write(records);
          indexed = records.length;
        }
        assert.equal((await request("/library/_refresh", undefined, "POST"))._shards.failed, 0);
        const count = (await request("/library/_count")).count;
        assert.equal(count, (await one(db, "SELECT count(*)::int AS n FROM pages")).n);
        return { state, sequence };
      },
      "read",
    );
    ready = checkpoint;
    mark(ready.state);
    const ms = performance.now() - start;
    const bytes = (await request("/library/_stats/store"))._all.primaries.store.size_in_bytes;
    return { indexed, ms, bytes };
  }
  return {
    env: { NOTESENSE_BENCHMARK_ENDPOINT: root, NOTESENSE_BENCHMARK_CHECKPOINT: path },
    sync,
  };
}
