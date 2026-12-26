import { createHash, randomUUID } from "node:crypto";
import {
  createReadStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { DatabaseSync, backup } from "node:sqlite";
import { ensure } from "./contract";
import { libraryPath, openControl, openLibrary, transaction, type Db } from "./database";
import { checkpoint, replay, type RecordOfChange } from "./history";
import { maintain } from "./maintenance";
import { current } from "./pages";
import { signal } from "./publication";
import { integrity, verifyPages } from "./verify";
import { recoveryMs } from "../../web/src/sync/protocol";

type Inventory = { version: 1; control: string; accounts: Record<string, string> };

async function hash(path: string) {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(path)) digest.update(chunk);
  return digest.digest("hex");
}

async function copy(from: string, to: string) {
  const source = new DatabaseSync(from, { readOnly: true, timeout: 5000 });
  try {
    await backup(source, to, { rate: 256 });
  } finally {
    source.close();
  }
}

async function isolated(dest: string, run: (dir: string) => Promise<unknown>) {
  const target = resolve(dest);
  ensure(!existsSync(target), "unavailable");
  const dir = mkdtempSync(join(dirname(target), ".notesense-recovery-"));
  try {
    writeFileSync(join(dir, "INCOMPLETE"), "Do not serve this directory.\n");
    const result = await run(dir);
    rmSync(join(dir, "INCOMPLETE"));
    ensure(!existsSync(target), "unavailable");
    renameSync(dir, target);
    return result;
  } catch (error) {
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

function owners(control: Db) {
  integrity(control);
  return control
    .prepare("SELECT owner FROM accounts WHERE ready=1 ORDER BY owner")
    .all()
    .map((row) => String(row.owner));
}

export function snapshot(source: string, dest: string) {
  return isolated(dest, async (dir) => {
    const path = join(dir, "control.sqlite");
    await copy(join(source, "control.sqlite"), path);
    const control = new DatabaseSync(path, { readOnly: true });
    const inventory: Inventory = { version: 1, control: await hash(path), accounts: {} };
    let pages = 0,
      objects = 0;
    try {
      for (const owner of owners(control)) {
        const file = libraryPath(dir, owner);
        await copy(libraryPath(source, owner), file);
        const db = openLibrary(dir, owner, "read");
        try {
          ensure(checkpoint(db).bound, "unavailable");
          const counts = await verifyPages(db);
          pages += counts.pages;
          objects += counts.objects;
        } finally {
          db.close();
        }
        inventory.accounts[owner] = await hash(file);
      }
    } finally {
      control.close();
    }
    writeFileSync(join(dir, "snapshot.json"), JSON.stringify(inventory));
    return { accounts: Object.keys(inventory.accounts).length, pages, objects };
  });
}

function reconcile(db: Db, record: RecordOfChange) {
  const { page, generation, action, accepted, expires } = record;
  const head = current(db, page);
  ensure(action === "trash" ? expires === accepted + recoveryMs : expires === null, "unavailable");
  const sequence = signal(db, page, generation, action, accepted, expires);
  if (head) {
    const wasRemoved = head.expiresAt !== null;
    ensure((action === "trash") !== wasRemoved, "unavailable");
    ensure(generation === head.generation + (action === "expire" ? 0 : 1), "unavailable");
    if (action !== "expire") {
      if (action === "restore") ensure(accepted < head.expiresAt!, "unavailable");
      db.prepare("UPDATE pages SET generation=?,sequence=?,expiresAt=? WHERE id=?").run(
        generation,
        sequence,
        expires,
        page,
      );
      return;
    }
    ensure(accepted >= head.expiresAt!, "unavailable");
    db.prepare("DELETE FROM pages WHERE id=?").run(page);
  }
  // Creation after the backup has no bytes to recover. Reserve the ID so
  // that an older device cannot recreate a superseded generation.
  db.prepare("INSERT OR REPLACE INTO retired VALUES(?,?,?)").run(page, generation, sequence);
}

export function recover(
  source: string,
  history: string,
  dest: string,
  clock: () => number = Date.now,
) {
  return isolated(dest, async (dir) => {
    const inventory = JSON.parse(readFileSync(join(source, "snapshot.json"), "utf8")) as Inventory;
    const path = join(source, "control.sqlite");
    ensure(inventory.version === 1 && inventory.control === (await hash(path)), "unavailable");
    await copy(path, join(dir, "control.sqlite"));
    const control = openControl(dir);
    let pages = 0,
      objects = 0;
    try {
      const accounts = owners(control);
      ensure(accounts.length === Object.keys(inventory.accounts).length, "unavailable");
      transaction(control, () =>
        control.exec(
          "DELETE FROM attempts; DELETE FROM sessions; DELETE FROM accounts WHERE ready=0",
        ),
      );
      mkdirSync(join(dir, "history"), { mode: 0o700 });
      for (const owner of accounts) {
        const file = libraryPath(source, owner);
        ensure(inventory.accounts[owner] === (await hash(file)), "unavailable");
        await copy(file, libraryPath(dir, owner));
        await copy(libraryPath(history, owner), libraryPath(join(dir, "history"), owner));
        const db = openLibrary(dir, owner);
        try {
          integrity(db);
          transaction(db, () => {
            db.prepare("UPDATE library SET epoch=?").run(randomUUID());
            db.exec(`UPDATE cursors SET secret=randomblob(32);
              UPDATE pages SET version=lower(hex(randomblob(16)));
              DELETE FROM resources WHERE published IS NULL`);
          });
          replay(db, (event) => reconcile(db, event));
          maintain(db, clock());
          const counts = await verifyPages(db, true);
          pages += counts.pages;
          objects += counts.objects;
          integrity(db);
        } finally {
          db.close();
        }
      }
      return { accounts: accounts.length, pages, objects };
    } finally {
      control.close();
    }
  });
}
