import { transaction, type Db } from "./database";
import { flush, remember } from "./history";
import { signal } from "./publication";
import { collectStaging } from "./uploads";
import type { Pool } from "./pool";

export function expire(db: Db, id: string, generation: number, now: number) {
  const expired = transaction(db, () => {
    const removed = db
      .prepare("DELETE FROM pages WHERE id=? AND generation=? AND expiresAt<=?")
      .run(id, generation, now);
    if (!removed.changes) return false;
    // Cascades retire every published object and both recovery slots.
    // Pending uploads are not yet linked by a foreign key.
    db.prepare("DELETE FROM resources WHERE page=?").run(id);
    const sequence = signal(db, id, generation, "expire", now, null);
    remember(db, sequence);
    db.prepare("INSERT INTO retired VALUES(?,?,?)").run(id, generation, sequence);
    return true;
  });
  if (expired) flush(db);
  return expired;
}

export function maintain(db: Db, now: number) {
  flush(db);
  collectStaging(db, now);
  const due = db.prepare("SELECT id,generation FROM pages WHERE expiresAt<=?").all(now);
  for (const page of due) expire(db, String(page.id), Number(page.generation), now);
}

export async function sweep(pool: Pool, now: () => number) {
  const owners = await pool.control("owners");
  for (const owner of owners) await pool.write(owner, "maintain", now());
}
