import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { assembly } from "./service.mjs";
import { reviewer } from "./review.mjs";
import { staff, dynamics, testGroup } from "./directory.mjs";
import { rows, hitKey, oracle, expected } from "./workload.mjs";

export function spans(response) {
  const header = response.headers.get("server-timing");
  assert.ok(header);
  const result = Object.fromEntries(
    header.split(", ").map((s) => {
      const [key, value] = s.split(";dur=");
      assert.ok(Number.isFinite(Number(value)) && Number(value) >= 0);
      return [key, Number(value)];
    }),
  );
  for (const metric of ["directory", "queue", "database", "service"]) assert.ok(metric in result);
  return result;
}

export async function plans(db, requireGin) {
  const sql = JSON.parse(execFileSync("dotnet", [assembly("Benchmark"), "plans"]));
  const common = [[dynamics, testGroup], staff.Both, Number.MAX_SAFE_INTEGER, ""];
  const explain = async (statement, ...more) => {
    const plan = (
      await rows(db, "EXPLAIN (ANALYZE,BUFFERS,FORMAT TEXT) " + statement, ...common, ...more)
    ).map((r) => r["QUERY PLAN"]);
    assert(
      !plan.some((line) => /\b(resources|items|reports)\b/.test(line)),
      "Search read item or report payloads",
    );
    return plan;
  };
  const index = await explain(sql.indexed, "%dolphin%");
  if (requireGin)
    assert(
      index.some((s) => s.includes("fragment_infix")),
      "Trigram GIN required",
    );
  return {
    index,
    common: await explain(sql.scan, 96, "the"),
    short: await explain(sql.scan, 512, "ph"),
    punctuation: await explain(sql.scan, 512, "%"),
  };
}

export async function compare(
  app,
  independent,
  who,
  corrected,
  fallback = false,
  ids,
  target = app.url,
) {
  const user = await reviewer(app, who, "p00037");
  const native = await user.read("/search", { query: "Dolphin" }, 200, {}, independent);
  const indexed = await user.read("/search", { query: "Dolphin" }, 200, {}, target);
  const timings = spans(indexed);
  assert.equal(spans(native).secondary, undefined);
  assert.equal(timings.fallback !== undefined, fallback);
  assert.equal(timings.secondary !== undefined, !fallback && who !== "Jo");
  assert.deepEqual(indexed.json(), native.json());
  const actual = native.json().rows;
  if (ids)
    assert.deepEqual(
      actual.map((r) => r.id),
      ids,
    );
  else assert.deepEqual(actual.map(hitKey), oracle(who, corrected));
  return { who, fallback, corrected, hits: actual.map(hitKey), timings };
}

// The synthetic dictionary has no punctuation, capital Qz or literal percent.
// These expectations are computed independently from the SQL search projection.
export async function controls(app, count, corrected = false) {
  const user = await reviewer(app, "Both", "p00037");
  const summary = [];
  for (const [query, identities] of [
    ["Dolphin", expected.slice(corrected ? 1 : 0)],
    ["olph", expected.slice(corrected ? 1 : 0)],
    ["20%_!", []],
    ["%", []],
    ["_", []],
    ["!", []],
    ["absent-search-9967", []],
    ["Qz", []],
  ]) {
    const r = await user.read("/search", { query });
    assert.deepEqual(r.json().rows.map(hitKey), identities);
    summary.push({ query, hits: identities, timings: spans(r) });
  }
  const latest = Array.from({ length: 20 }, (_, i) => "p" + String(count - i).padStart(5, "0"));
  if (corrected) {
    latest.pop();
    latest.unshift("p00037");
  }
  for (const query of ["  ", "e", "te", "test report"]) {
    const response = await user.read("/search", { query });
    const { rows, after } = response.json();
    assert.ok(after);
    assert.deepEqual(
      rows.map((r) => r.id),
      latest,
    );
    for (const r of rows) {
      if (!query.trim()) assert.equal(r.field, undefined);
      else {
        assert.equal(r.field, "title");
        assert.equal(r.excerpt, r.title);
      }
    }
    summary.push({ query, hits: rows.map(hitKey), timings: spans(response) });
  }
  return summary;
}
