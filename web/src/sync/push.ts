import { request, transact } from "../storage/database";
import { valid } from "../storage/validation";
import type { Client } from "./client";
import { acknowledge, freeze, markSubmitted, sources } from "./flight";
import {
  preconditions,
  chunkBytes,
  ServiceError,
  type Command,
  type Progress,
  type Publication,
  type Result,
  type Upload,
} from "./protocol";
import type { Guard, Flight } from "./queue";

function send(client: Client, { command, patch }: Publication) {
  const methods = { create: "PUT", update: "PATCH", trash: "DELETE", restore: "POST" } as const;
  const path =
    "/pages/" + encodeURIComponent(command.id) + (command.action === "restore" ? "/restore" : "");
  return client.request<Result>(path, {
    method: methods[command.action],
    headers: preconditions(command),
    ...(patch && { json: patch }),
  });
}

async function upload(client: Client, file: Upload, bytes: Uint8Array, check: () => Promise<void>) {
  const { page, edition, id, kind, digest } = file;
  const path = "/uploads/" + encodeURIComponent(id);
  const params = new URLSearchParams({ page, edition });
  let state: Progress = { parts: [], complete: false };
  try {
    state = await client.request<Progress>(path + "?" + params);
  } catch (error) {
    if (!(error instanceof ServiceError && error.code === "missing")) throw error;
  }
  if (state.complete) return;
  const received = new Set(state.parts);
  params.set("kind", kind);
  params.set("bytes", String(file.bytes));
  params.set("digest", digest);
  for (let start = 0; start < bytes.length; start += chunkBytes) {
    const part = start / chunkBytes;
    if (received.has(part)) continue;
    await check();
    state = await client.request<Progress>(path + "/parts/" + part + "?" + params, {
      method: "PUT",
      bytes: bytes.subarray(start, start + chunkBytes),
    });
  }
  if (!state.complete) throw new ServiceError("incomplete");
}

function verify(command: Command, outcome: Result) {
  valid(
    outcome.id === command.id &&
      outcome.mutation === command.mutation &&
      typeof outcome.version === "string" &&
      !!outcome.version &&
      Number.isSafeInteger(outcome.sequence) &&
      outcome.sequence > 0 &&
      Number.isSafeInteger(outcome.generation) &&
      outcome.generation > 0 &&
      Number.isSafeInteger(outcome.editedAt) &&
      (command.action === "trash"
        ? Number.isSafeInteger(outcome.expiresAt)
        : outcome.expiresAt === null),
  );
}

export async function deliver(
  db: IDBDatabase,
  client: Client,
  id: string,
  nextId: () => string,
  guard: Guard,
) {
  async function check() {
    await transact(db, ["sync", "conflicts"], "readonly", async (table) => {
      await guard(table);
      if (await request(table("conflicts").getKey(id))) throw new ServiceError("stale");
    });
  }
  await check();
  const flight = await freeze(db, id, nextId, guard);
  if (!flight) return false;
  const { command } = flight.request;
  if (command.epoch !== client.account.epoch) throw new ServiceError("epoch");
  async function submit(frozen: Flight) {
    await check();
    const outcome = await send(client, frozen.request);
    verify(command, outcome);
    return acknowledge(db, outcome, guard);
  }
  // A missing staging record can mean publication succeeded. Replay the
  // exact request first, including its original object and mutation IDs.
  if (flight.submitted) {
    try {
      return await submit(flight);
    } catch (error) {
      if (!(error instanceof ServiceError && error.code === "incomplete")) throw error;
    }
  }
  for (const { upload: file, bytes } of await sources(db, flight))
    await upload(client, file, bytes, check);
  await markSubmitted(db, command, guard);
  return submit(flight);
}
