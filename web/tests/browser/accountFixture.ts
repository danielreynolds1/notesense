import { onTestFinished } from "vitest";
import { openAccount, request, transact } from "../../src/storage/database";
import { newId } from "../../src/ui/newId";
import { localStore } from "../../src/storage/local";
import { initialiseEpoch, pending, readBase } from "../../src/sync/queue";
import { freeze, markSubmitted, acknowledge } from "../../src/sync/flight";
import type { Result } from "../../src/sync/protocol";

export async function accountFixture(owner = newId()) {
  const db = await openAccount(owner);
  const store = localStore(db, newId);
  await initialiseEpoch(db, "epoch");
  onTestFinished(async () => {
    db.close();
    await request(indexedDB.deleteDatabase(db.name));
  });
  return { owner, db, store };
}

export const queue = (db: IDBDatabase, id = "p") =>
  transact(db, ["pending"], "readonly", (t) => pending(t, id));
export const base = (db: IDBDatabase, id = "p") =>
  transact(db, ["pins"], "readonly", (t) => readBase(t, id));
export const keys = (db: IDBDatabase, name: string) =>
  request(db.transaction(name).objectStore(name).getAllKeys());

export async function submit(db: IDBDatabase, sequence: number, id = "p", ack = true) {
  const flight = await freeze(db, id, newId);
  if (!flight) throw new Error("Missing outgoing change");
  const { command } = flight.request;
  await markSubmitted(db, command);
  const result: Result = {
    id,
    version: "server" + sequence,
    mutation: command.mutation,
    sequence,
    generation: 1,
    editedAt: sequence,
    expiresAt: null,
  };
  if (ack) await acknowledge(db, result);
  return { flight, result };
}
