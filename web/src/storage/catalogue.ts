import { request, transact, type Tables } from "./database";

export type Entry = Readonly<{
  id: string;
  title: string;
  editedAt: number;
  current: number;
  previous: number | null;
  previousTime: number | null;
  savedAt: number;
  writeId: string;
  generation: number;
  deletedAt: number | null;
}>;

export type Writer = Readonly<{ token: string; method: "lock" | "lease"; expiresAt: number }>;

export class StalePage extends Error {
  constructor() {
    super("The page or its editing rights changed. Keep your edits as a separate copy.");
  }
}

export function requireCurrent(condition: unknown): asserts condition {
  if (!condition) throw new StalePage();
}

export function sameVersion(a: Entry | undefined, b: Entry | undefined) {
  return (
    a?.id === b?.id &&
    a?.current === b?.current &&
    a?.writeId === b?.writeId &&
    a?.generation === b?.generation &&
    a?.deletedAt === b?.deletedAt
  );
}

export function listPages(db: IDBDatabase): Promise<Entry[]> {
  return transact(db, ["catalogue"], "readonly", (table) => request(table("catalogue").getAll()));
}

export function findEntry(table: Tables, id: string): Promise<Entry | undefined> {
  return request(table("catalogue").get(id));
}

export async function ownedEntry(table: Tables, id: string, token: string, now: () => number) {
  const [entry, writer]: [Entry | undefined, Writer | undefined] = await Promise.all([
    findEntry(table, id),
    request(table("writers").get(id)),
  ]);
  requireCurrent(writer?.token === token && writer.expiresAt > now());
  return entry;
}
