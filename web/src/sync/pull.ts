import { request, transact } from "../storage/database";
import { valid } from "../storage/validation";
import type { Client } from "./client";
import { ServiceError, type Head, type Listing, type Feed, type Change } from "./protocol";
import type { Guard } from "./queue";

export type Known = Change & { pass?: string; absent?: boolean };
type Progress = {
  epoch: string;
  phase: "active" | "trash" | "changes";
  after: string | null;
  water: string | null;
  pass: string | null;
};

export function checkChange(row: Change) {
  valid(
    typeof row?.id === "string" &&
      /^[A-Za-z0-9_-]{1,256}$/.test(row.id) &&
      Number.isSafeInteger(row.sequence) &&
      row.sequence > 0 &&
      Number.isSafeInteger(row.generation) &&
      row.generation > 0,
  );
  if ("retired" in row) {
    valid(row.retired === true);
    return;
  }
  valid(
    typeof row.title === "string" &&
      row.title.trim() === row.title &&
      !!row.title &&
      Number.isSafeInteger(row.editedAt) &&
      Number.isFinite(new Date(row.editedAt).getTime()) &&
      typeof row.version === "string" &&
      /^[A-Za-z0-9_-]{1,256}$/.test(row.version) &&
      (row.expiresAt === null || Number.isSafeInteger(row.expiresAt)),
  );
}

function nextPage(previous: Progress, listing: Listing): Progress {
  const { phase } = previous;
  const water = previous.water ?? listing.changes;
  valid(typeof water === "string" && !!water);
  if (listing.after) {
    valid(typeof listing.after === "string" && listing.after !== previous.after);
    return { ...previous, water, after: listing.after };
  }
  valid(listing.after === null);
  return phase === "active"
    ? { ...previous, phase: "trash", water, after: null }
    : { ...previous, phase: "changes", after: water, water: null };
}

// Persist each slice and its next cursor together. Only after replay from
// the first slice's water mark may an unseen listing entry be retired.
export async function pull(
  db: IDBDatabase,
  client: Client,
  guard: Guard,
  nextId: () => string,
  apply: (rows: Known[]) => void,
) {
  const epoch = client.account.epoch;
  const stored: Progress | undefined = await transact(db, ["sync"], "readonly", (table) =>
    request(table("sync").get("progress")),
  );
  const initial = (): Progress => ({
    epoch,
    phase: "active",
    after: null,
    water: null,
    pass: nextId(),
  });
  let position: Progress = stored?.epoch === epoch ? stored : initial();
  let restarted = false;
  for (;;) {
    const { phase, after, pass } = position;
    let rows: Change[];
    let next: Progress;
    let done = false;
    try {
      if (phase === "changes") {
        valid(after);
        const feed = await client.request<Feed>("/changes?after=" + encodeURIComponent(after));
        valid(typeof feed.after === "string" && !!feed.after && typeof feed.more === "boolean");
        valid(!feed.more || (feed.after !== after && feed.rows.length));
        rows = feed.rows;
        done = !feed.more;
        next = { ...position, after: feed.after, pass: done ? null : pass };
      } else {
        const page = await client.request<Listing>(
          "/pages?state=" + phase + (after ? "&after=" + encodeURIComponent(after) : ""),
        );
        rows = page.rows;
        valid(page.rows.every((row: Head) => (row.expiresAt === null) === (phase === "active")));
        next = nextPage(position, page);
      }
    } catch (error) {
      if (restarted || !(error instanceof ServiceError && error.code === "cursor")) throw error;
      restarted = true;
      position = initial();
      continue;
    }
    valid(Array.isArray(rows) && rows.length <= 500);
    rows.forEach(checkChange);
    valid(new Set(rows.map((row) => row.id)).size === rows.length);
    const updates = await transact(db, ["heads", "sync"], "readwrite", async (table) => {
      await guard(table);
      const heads = table("heads");
      const updates: Known[] = [];
      // Listing pages are a point-in-time pass. A small, live feed may race
      // a direct page open. Preserve the newer known head in that case.
      if (pass && phase !== "changes") {
        for (const row of rows) {
          const known = { ...row, pass };
          heads.put(known, row.id);
          updates.push(known);
        }
      } else {
        const saved: (Known | undefined)[] = await Promise.all(
          rows.map((row) => request(heads.get(row.id))),
        );
        for (const [index, row] of rows.entries()) {
          const newer = saved[index];
          if (!pass && newer && newer.sequence > row.sequence) continue;
          const known = pass ? { ...row, pass } : row;
          heads.put(known, row.id);
          updates.push(known);
        }
      }
      if (done && pass) {
        const previous: Known[] = await request(heads.getAll());
        for (const row of previous)
          if (row.pass !== pass) {
            const absent: Known = {
              id: row.id,
              generation: row.generation,
              sequence: 0,
              retired: true,
              absent: true,
            };
            heads.put(absent, row.id);
            updates.push(absent);
          }
      }
      if (done) {
        const previousEpoch = await request(table("sync").get("epoch"));
        if (previousEpoch && previousEpoch !== epoch) table("sync").put(epoch, "reviewEpoch");
        table("sync").put(epoch, "epoch");
      }
      table("sync").put(next, "progress");
      return updates;
    });
    apply(updates);
    if (done) return;
    position = next;
  }
}

export function sameHead(a: Known | undefined, b: Known | undefined) {
  return (
    !!a &&
    !!b &&
    a.id === b.id &&
    a.generation === b.generation &&
    a.sequence === b.sequence &&
    ("retired" in a
      ? "retired" in b
      : !("retired" in b) && a.version === b.version && a.expiresAt === b.expiresAt)
  );
}
