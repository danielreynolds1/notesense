import { createHmac, timingSafeEqual } from "node:crypto";
import type { Db } from "./database";
import { ensure } from "./contract";

export type Cursor = { sequence: number; at?: number; id?: string };
export function highWater(db: Db) {
  return Number(db.prepare("SELECT coalesce(max(sequence),0) AS value FROM events").get()!.value);
}

// Include the operation and restore epoch in the signature. A continuation
// carries no query text or credentials and is verified in its owner's file.
function sign(db: Db, scope: string, body: string) {
  const row = db.prepare("SELECT secret,epoch FROM cursors,library").get()!;
  return createHmac("sha256", row.secret as Uint8Array)
    .update(JSON.stringify([row.epoch, scope, body]))
    .digest("base64url");
}
export function cursor(db: Db, scope: string, data: Cursor) {
  const body = Buffer.from(JSON.stringify(data)).toString("base64url");
  return body + "." + sign(db, scope, body);
}
export function resume(db: Db, scope: string, value: unknown): Cursor {
  ensure(typeof value === "string" && value.length <= 2048, "cursor");
  const pieces = value.split(".");
  const [body, tag] = pieces;
  ensure(pieces.length === 2 && body && tag && /^[A-Za-z0-9_-]{43}$/.test(tag), "cursor");
  ensure(timingSafeEqual(Buffer.from(tag), Buffer.from(sign(db, scope, body))), "cursor");
  return JSON.parse(Buffer.from(body, "base64url").toString()) as Cursor;
}
