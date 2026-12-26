import { findEntry, requireCurrent } from "../storage/catalogue";
import { accountStores, documentStores, request, transact, type Tables } from "../storage/database";
import { readEditions } from "../storage/editions";
import type { StoredItem } from "../storage/document";
import { files, pack, type PartSource } from "./content";
import { difference, type Outline } from "./delta";
import { recoveryMs } from "./protocol";
import type { Change, Command, Head, Manifest, Patch, Result } from "./protocol";
import {
  baseKey,
  flightKey,
  itemKey,
  outlineKey,
  readBase,
  readFlight,
  pending,
  retain,
  type Base,
  type Flight,
  type Guard,
} from "./queue";

async function additions(table: Tables, outline: Outline, previous: number) {
  const background = outline.page.background;
  if (background.kind === "white" || background.revisions.length === previous) return [];
  const editions = await readEditions(table, outline.page.id, outline, previous);
  requireCurrent(
    !editions.recovery && editions.verified.length === background.revisions.length - previous,
  );
  return editions.verified;
}

async function changes(table: Tables, base: Base | undefined, outline: Outline) {
  const { id, layers } = outline.page;
  const items = new Map<string, StoredItem>();
  const prior = new Map(base?.outline.page.layers.map((layer) => [layer.id, new Map(layer.items)]));
  await Promise.all(
    layers.flatMap((layer) =>
      layer.items.map(async ([item, revision]) => {
        if (prior.get(layer.id)?.get(item) === revision) return;
        const stored: StoredItem | undefined =
          (await request(table("items").get([id, layer.id, item, revision]))) ??
          (await request(table("pins").get(itemKey(id, layer.id, item, revision))));
        requireCurrent(stored?.id === item);
        items.set(JSON.stringify([layer.id, item]), stored);
      }),
    ),
  );
  return difference(base?.outline ?? null, outline, (layer, [item]) =>
    items.get(JSON.stringify([layer, item]))!,
  );
}

// Hash new files outside IndexedDB. Recheck the head of the queue afterwards.
// A save during preparation may have coalesced the proposed operation away.
export async function freeze(
  db: IDBDatabase,
  id: string,
  nextId: () => string,
  guard?: Guard,
): Promise<Flight | null> {
  const input = await transact(
    db,
    [...accountStores, "items", ...documentStores],
    "readonly",
    async (table) => {
      const queue = await pending(table, id);
      const op = queue?.operations[0];
      if (!queue || !op) return null;
      if (op.frozen) {
        const flight = await readFlight(table, id);
        requireCurrent(flight?.request.command.mutation === op.mutation);
        return { flight };
      }
      const command: Command = {
        id,
        epoch: queue.epoch,
        base: queue.base,
        mutation: op.mutation,
        action: op.kind === "save" ? (queue.base ? "update" : "create") : op.kind,
      };
      if (op.kind !== "save") return { command, op, patch: null, editions: [] };
      const base = await readBase(table, id);
      requireCurrent((base?.head.version ?? null) === queue.base);
      const outline: Outline = await request(table("pins").get(outlineKey(id, op.mutation)));
      const [patch, editions] = await Promise.all([
        changes(table, base, outline),
        additions(table, outline, base?.remote.page.background.length ?? 0),
      ]);
      return { command, op, patch, editions };
    },
  );
  if (!input) return null;
  if (input.flight) return input.flight;
  const { command, patch, editions, op } = input;
  if (patch && editions.length) {
    patch.append = [];
    for (const revision of editions) patch.append.push((await pack(id, revision, nextId)).edition);
  }
  return transact(db, [...accountStores], "readwrite", async (table) => {
    await guard?.(table);
    const latest = await pending(table, id);
    const first = latest?.operations[0];
    if (
      !latest ||
      !first ||
      first.frozen ||
      first.mutation !== op.mutation ||
      latest.base !== command.base ||
      latest.epoch !== command.epoch
    )
      return null;
    first.frozen = true;
    const flight: Flight = { operation: first, submitted: false, request: { command, patch } };
    table("pins").add(flight, flightKey(id));
    table("pending").put(latest, id);
    return flight;
  });
}

// Accepted editions never rotate out with the two notes saves. The persisted
// descriptors bind retries to the original object IDs, lengths and hashes.
export async function sources(db: IDBDatabase, flight: Flight): Promise<PartSource[]> {
  const {
    command: { id, mutation },
    patch,
  } = flight.request;
  if (!patch?.append?.length) return [];
  const revisions = await transact(db, ["pins", ...documentStores], "readonly", async (table) => {
    const outline: Outline = await request(table("pins").get(outlineKey(id, mutation)));
    const background = outline.page.background;
    requireCurrent(background.kind === "document");
    return additions(table, outline, background.revisions.length - patch.append!.length);
  });
  const result: PartSource[] = [];
  for (const [i, revision] of revisions.entries()) {
    const expected = patch.append[i]!;
    const ids = files(expected).map(([, file]) => file.id);
    const { edition, objects } = await pack(id, revision, () => ids.shift()!);
    requireCurrent(JSON.stringify(edition) === JSON.stringify(expected));
    result.push(...objects);
  }
  return result;
}

export function markSubmitted(db: IDBDatabase, command: Command, guard?: Guard) {
  return transact(db, ["pins", "sync", "pending"], "readwrite", async (table) => {
    await guard?.(table);
    const flight = await readFlight(table, command.id);
    requireCurrent(flight?.request.command.mutation === command.mutation);
    if (command.action === "trash") {
      const queue = await pending(table, command.id);
      const op = queue?.operations[0];
      requireCurrent(queue && op?.mutation === command.mutation);
      op.submitted = true;
      table("pending").put(queue, command.id);
    }
    flight.submitted = true;
    table("pins").put(flight, flightKey(command.id));
  });
}

function remoteOutline(
  base: Base | undefined,
  outline: Outline,
  mutation: string,
  patch: Patch,
): Manifest {
  const old = new Map(base?.remote.page.layers.map((layer) => [layer.id, new Map(layer.items)]));
  const local = new Map(base?.outline.page.layers.map((layer) => [layer.id, new Map(layer.items)]));
  const layers = outline.page.layers.map((layer) => ({
    ...layer,
    items: layer.items.map(([id, revision]) => {
      const version =
        local.get(layer.id)?.get(id) === revision ? old.get(layer.id)?.get(id) : mutation;
      requireCurrent(version);
      return [id, version] as const;
    }),
  }));
  return {
    ...outline,
    page: {
      id: outline.page.id,
      layers,
      background: [...(base?.remote.page.background ?? []), ...(patch.append ?? [])],
    },
  };
}

export async function acknowledge(db: IDBDatabase, result: Result, guard?: Guard) {
  const { id, mutation } = result;
  return transact(db, [...accountStores, "catalogue"], "readwrite", async (table) => {
    await guard?.(table);
    const queue = await pending(table, id);
    const first = queue?.operations[0];
    const flight = await readFlight(table, id);
    if (
      !queue ||
      !first?.frozen ||
      first.mutation !== mutation ||
      flight?.request.command.mutation !== mutation ||
      !flight.submitted
    )
      return false;
    const base = await readBase(table, id);
    const latest: Change | undefined = await request(table("heads").get(id));
    const outline: Outline | undefined =
      first.kind === "save"
        ? await request(table("pins").get(outlineKey(id, mutation)))
        : base?.outline;
    const title =
      first.title ??
      outline?.title ??
      (latest && !("retired" in latest) ? latest.title : undefined);
    requireCurrent(
      title &&
        result.version &&
        Number.isSafeInteger(result.sequence) &&
        result.sequence > 0 &&
        Number.isSafeInteger(result.generation),
    );
    const head: Head = {
      id,
      title,
      version: result.version,
      generation: result.generation,
      editedAt: result.editedAt,
      expiresAt: result.expiresAt,
      sequence: result.sequence,
    };
    if (!latest || latest.sequence <= head.sequence) table("heads").put(head, id);
    if (first.kind === "save") {
      const patch = flight.request.patch;
      requireCurrent(outline && patch);
      const remote = remoteOutline(base, outline, mutation, patch);
      table("pins").put(
        {
          epoch: queue.epoch,
          head,
          revision: first.revision,
          writeId: first.writeId,
          outline,
          remote,
        } satisfies Base,
        baseKey(id),
      );
      table("pins").delete(outlineKey(id, mutation));
    } else {
      // A metadata-only restore must never bless an older cached document.
      if (base && base.head.version === flight.request.command.base)
        table("pins").put({ ...base, head }, baseKey(id));
      const row = await findEntry(table, id);
      if (
        row &&
        row.writeId === first.writeId &&
        queue.operations.length === 1 &&
        (!latest || latest.sequence <= head.sequence)
      ) {
        const deletedAt = head.expiresAt === null ? null : head.expiresAt - recoveryMs;
        table("catalogue").put({ ...row, deletedAt, generation: row.generation + 1 }, id);
      }
    }
    table("pins").delete(flightKey(id));
    queue.operations.shift();
    queue.base = head.version;
    if (queue.operations.length) table("pending").put(queue, id);
    else table("pending").delete(id);
    await retain(table, id, queue);
    return true;
  });
}
