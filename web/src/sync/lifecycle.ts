import { findEntry, requireCurrent } from "../storage/catalogue";
import { accountStores, request, transact } from "../storage/database";
import { flightKey, pending, readFlight, type Guard, type Pending } from "./queue";
import { sameHead } from "./pull";
import type { Head } from "./protocol";

export function cancelRemoval(db: IDBDatabase, id: string, mutation: string, valid: () => boolean) {
  return transact(db, [...accountStores, "catalogue"], "readwrite", async (table) => {
    const row = await findEntry(table, id);
    const queue = await pending(table, id);
    const op = queue?.operations.at(-1);
    requireCurrent(
      row &&
        row.deletedAt !== null &&
        queue &&
        op?.kind === "trash" &&
        op.mutation === mutation &&
        op.writeId === row.writeId &&
        !op.submitted &&
        !(await request(table("conflicts").getKey(id))),
    );
    if (op.frozen) {
      const flight = await readFlight(table, id);
      requireCurrent(flight && flight.request.command.mutation === mutation && !flight.submitted);
      table("pins").delete(flightKey(id));
    }
    requireCurrent(valid());
    queue.operations.pop();
    if (queue.operations.length) table("pending").put(queue, id);
    else table("pending").delete(id);
    table("catalogue").put({ ...row, deletedAt: null, generation: row.generation + 1 }, id);
  });
}

export function requestRestore(
  db: IDBDatabase,
  head: Head,
  mutation: string,
  valid: () => boolean,
  now = Date.now,
) {
  return transact(db, [...accountStores, "catalogue"], "readwrite", async (table) => {
    const { id } = head;
    const row = await findEntry(table, id);
    const epoch = await request(table("sync").get("epoch"));
    requireCurrent(
      epoch &&
        !(await pending(table, id)) &&
        !(await request(table("conflicts").getKey(id))) &&
        sameHead(await request(table("heads").get(id)), head) &&
        head.expiresAt !== null &&
        now() < head.expiresAt &&
        valid(),
    );
    const op = {
      kind: "restore",
      mutation,
      revision: row?.current ?? 0,
      writeId: row?.writeId ?? head.version,
      title: head.title,
    } as const;
    table("pending").add({ id, epoch, base: head.version, operations: [op] } satisfies Pending, id);
  });
}

// A rejected restore contains no new content. Drop only this command after
// receipt lookup and let the latest generation determine what remains.
export function rejectRestore(db: IDBDatabase, id: string, guard: Guard) {
  return transact(db, [...accountStores], "readwrite", async (table) => {
    await guard(table);
    const queue = await pending(table, id);
    const op = queue?.operations[0];
    const flight = await readFlight(table, id);
    if (
      !queue ||
      queue.operations.length !== 1 ||
      op?.kind !== "restore" ||
      flight?.request.command.mutation !== op.mutation
    )
      return false;
    table("pins").delete(flightKey(id));
    table("pending").delete(id);
    return true;
  });
}
