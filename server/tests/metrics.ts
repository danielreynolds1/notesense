import { one, type Store } from "../src/repo/store";
export function percentiles(values: number[]) {
  if (!values.length) throw new Error("Missing samples");
  const sorted = values.toSorted((a, b) => a - b);
  const rank = (p: number) => Number(sorted[Math.ceil(values.length * p) - 1]!.toFixed(3));
  return { trials: values.length, p50: rank(0.5), p95: rank(0.95), p99: rank(0.99) };
}
export async function profileIndex(db: Store) {
  return (await one(
    db,
    `SELECT pg_database_size(current_database())::float8 AS "dbBytes",
    pg_relation_size('fragment_infix')::float8 AS "indexBytes",
    pg_total_relation_size('fragments')::float8 AS "projectionBytes",current_setting('server_version') AS postgres`,
  ))!;
}
