import type { Point } from "../model/geometry";
import { ownedEntry, requireCurrent } from "./catalogue";
import { request, transact } from "./database";

export type ViewPreference = Readonly<{
  selectedLayerId: string;
  centre: Point;
  zoom: number;
  revisionId?: string;
}>;

export function preference(db: IDBDatabase, id?: string): Promise<unknown> {
  return transact(db, ["preferences"], "readonly", (table) =>
    request(table("preferences").get(id === undefined ? "last" : ["view", id])),
  );
}

export function remember(
  db: IDBDatabase,
  id: string,
  token: string,
  generation: number,
  value: ViewPreference | "last",
  now = Date.now,
) {
  return transact(db, ["preferences", "writers", "catalogue"], "readwrite", async (table) => {
    const entry = await ownedEntry(table, id, token, now);
    requireCurrent(entry?.generation === generation && entry.deletedAt === null);
    if (value === "last") table("preferences").put(id, "last");
    else table("preferences").put(value, ["view", id]);
  });
}
