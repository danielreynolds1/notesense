import { randomUUID } from "node:crypto";
import type { Region } from "../../web/src/model/background";
import type { Bounds } from "../../web/src/model/geometry";
import {
  recoveryMs,
  type Manifest,
  type Command,
  type Publication,
  type Result,
  type Upload,
} from "../../web/src/sync/protocol";
import { ensure } from "./contract";
import { type Db, identity, transaction } from "./database";
import { flush, remember } from "./history";
import { extract } from "./extract";
import { pin, verifyEdition } from "./objects";
import { current, payloads, readManifest, storeRevision, type Current } from "./pages";
import { project, unpublish } from "./projection";
import { resolvePatch } from "./resolve";
import { sha256 } from "./uploads";

function receipt(db: Db, command: Command, digest: string) {
  ensure(identity(db).epoch === command.epoch, "epoch");
  const row = db.prepare("SELECT * FROM receipts WHERE mutation=?").get(command.mutation);
  if (!row) return;
  ensure(
    row.target === command.id && row.action === command.action && row.digest === digest,
    "replay",
  );
  return JSON.parse(String(row.result)) as Result;
}

function compare(db: Db, { action, id, base }: Command, now: number) {
  const head = current(db, id);
  if (action === "create") {
    ensure(!head && base === null, "stale");
    ensure(!db.prepare("SELECT 1 FROM retired WHERE id=?").get(id), "retired");
  } else {
    ensure(head, "missing");
    ensure(head.version === base && (action === "restore") === (head.expiresAt !== null), "stale");
    ensure(head.expiresAt === null || head.expiresAt > now, "retired");
  }
  return head;
}

async function prepare(
  db: Db,
  { command, patch }: Publication,
  old: Current | undefined,
  now: number,
) {
  const { id, action, mutation } = command;
  if (action === "trash") return { kind: "trash" as const };
  const base = old ? readManifest(db, id, old.revision) : null;
  if (action === "restore") {
    ensure(base);
    const latest = base.page.background.at(-1);
    const worksheet = latest
      ? await extract(verifyEdition(db, id, latest, null).revision)
      : undefined;
    return { kind: "restore" as const, manifest: base, changed: payloads(db, base), worksheet };
  }
  ensure(patch);
  const objects: Upload[] = [];
  const anchors = new Map<string, readonly Region[]>();
  const appended = patch.append ?? [];
  let worksheet: string[] | undefined;
  for (const edition of appended) {
    const { revision, uploads } = verifyEdition(db, id, edition, now);
    worksheet = await extract(revision);
    objects.push(...uploads);
    anchors.set(edition.id, revision.layout.regions);
  }
  const get = db.prepare("SELECT bounds FROM anchors WHERE page=? AND edition=? AND key=?");
  const resolved = resolvePatch(id, mutation, base, patch, (edition, key) => {
    const added = anchors.get(edition);
    if (added) return added.find((r) => r.key === key)?.bounds;
    const row = get.get(id, edition, key);
    return row ? (JSON.parse(String(row.bounds)) as Bounds) : undefined;
  });
  return { kind: "content" as const, ...resolved, base, objects, anchors, appended, worksheet };
}

function releaseOld(db: Db, next: Current, manifest: Manifest, previous: Manifest | null) {
  if (!previous || next.revision < 3) return;
  const obsolete = readManifest(db, next.id, next.revision - 2);
  const keep = new Set<string>();
  for (const doc of [previous, manifest])
    for (const layer of doc.page.layers)
      for (const ref of layer.items) keep.add(JSON.stringify([layer.id, ...ref]));
  const remove = db.prepare("DELETE FROM items WHERE page=? AND layer=? AND item=? AND mutation=?");
  for (const layer of obsolete.page.layers)
    for (const ref of layer.items)
      if (!keep.has(JSON.stringify([layer.id, ...ref]))) remove.run(next.id, layer.id, ...ref);
  db.prepare("DELETE FROM revisions WHERE page=? AND revision=?").run(next.id, next.revision - 2);
}

export function signal(
  db: Db,
  id: string,
  generation: number,
  action: string,
  accepted: number,
  expires: number | null,
) {
  const result = db
    .prepare("INSERT INTO events(page,generation,action,accepted,expires) VALUES(?,?,?,?,?)")
    .run(id, generation, action, accepted, expires);
  return Number(result.lastInsertRowid);
}

function install(
  db: Db,
  work: Awaited<ReturnType<typeof prepare>>,
  old: Current | undefined,
  command: Command,
  now: number,
) {
  const { id, mutation, action } = command;
  const generation = (old?.generation ?? 1) + (work.kind === "content" ? 0 : 1);
  const expiresAt = work.kind === "trash" ? now + recoveryMs : null;
  const sequence = signal(db, id, generation, action, now, expiresAt);
  if (action === "trash" || action === "restore") remember(db, sequence);
  const version = randomUUID();
  const editedAt = work.kind === "content" ? now : old!.editedAt;
  if (work.kind === "content") {
    const next = {
      id,
      generation,
      expiresAt,
      sequence,
      version,
      editedAt,
      revision: (old?.revision ?? 0) + 1,
      title: work.manifest.title,
    };
    storeRevision(db, next, work.manifest, mutation, work.changed, work.appended);
    pin(db, work.objects, now);
    const save = db.prepare("INSERT INTO anchors VALUES(?,?,?,?)");
    for (const [edition, regions] of work.anchors)
      for (const r of regions) save.run(id, edition, r.key, JSON.stringify(r.bounds));
    releaseOld(db, next, work.manifest, work.base);
  } else {
    db.prepare("UPDATE pages SET version=?,generation=?,sequence=?,expiresAt=? WHERE id=?").run(
      version,
      generation,
      sequence,
      expiresAt,
      id,
    );
  }
  if (work.kind === "trash") unpublish(db, id);
  else project(db, work.manifest, work.changed, work.worksheet);
  return { id, mutation, version, sequence, generation, editedAt, expiresAt };
}

export async function publish(db: Db, request: Publication, time?: number): Promise<Result> {
  const { command } = request;
  const digest = sha256(JSON.stringify(request));
  // A matching receipt wins over the now-obsolete precondition and any
  // consumed upload IDs, even after a different device has advanced the page.
  const known = receipt(db, command, digest);
  flush(db);
  if (known) return known;
  const start = time ?? Date.now();
  const previous = compare(db, command, start);
  const work = await prepare(db, request, previous, start);
  const outcome = transaction(db, () => {
    const now = time ?? Date.now();
    const replay = receipt(db, command, digest);
    if (replay) return replay;
    const head = compare(db, command, now);
    const result = install(db, work, head, command, now);
    db.prepare("INSERT INTO receipts VALUES(?,?,?,?,?)").run(
      command.mutation,
      command.id,
      command.action,
      digest,
      JSON.stringify(result),
    );
    return result;
  });
  if (command.action === "trash" || command.action === "restore") flush(db);
  return outcome;
}
