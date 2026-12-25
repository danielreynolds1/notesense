import { request, transact, type Tables } from "./database";
import { DocumentError, fields, finite, identifier, valid } from "./validation";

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

export type CatalogueRow =
  | Entry
  | Readonly<{ id: string; title: string; editedAt: number; problem: string }>;

function timestamp(value: unknown) {
  const number = finite(value);
  valid(Number.isFinite(new Date(number).getTime()));
  return number;
}

function readEntry(id: string, value: unknown): Entry {
  const row = fields(value, [
    "id",
    "title",
    "editedAt",
    "current",
    "previous",
    "previousTime",
    "savedAt",
    "writeId",
    "generation",
    "deletedAt",
  ]);
  valid(identifier(row.id) === id);
  const current = finite(row.current);
  const generation = finite(row.generation);
  valid(
    Number.isSafeInteger(current) &&
      current >= 1 &&
      Number.isSafeInteger(generation) &&
      generation >= 1,
  );
  const previous = current === 1 ? null : current - 1;
  valid(row.previous === previous && (row.previousTime === null) === (previous === null));
  return {
    id,
    title: identifier(row.title),
    current,
    generation,
    previous,
    writeId: identifier(row.writeId),
    previousTime: row.previousTime === null ? null : timestamp(row.previousTime),
    deletedAt: row.deletedAt === null ? null : timestamp(row.deletedAt),
    editedAt: timestamp(row.editedAt),
    savedAt: timestamp(row.savedAt),
  };
}

export function listPages(db: IDBDatabase): Promise<CatalogueRow[]> {
  return transact(db, ["catalogue"], "readonly", async (table) => {
    const catalogue = table("catalogue");
    const [keys, values] = await Promise.all([
      request(catalogue.getAllKeys()),
      request(catalogue.getAll()),
    ]);
    const rows: CatalogueRow[] = [];
    for (const [offset, id] of keys.entries()) {
      // Only string keys can identify pages. Never infer ownership or a
      // deletion date from an invalid record.
      if (typeof id !== "string") continue;
      const raw: unknown = values[offset];
      try {
        rows.push(readEntry(id, raw));
      } catch (error) {
        if (!(error instanceof DocumentError)) throw error;
        const title =
          raw !== null &&
          typeof raw === "object" &&
          "title" in raw &&
          typeof raw.title === "string" &&
          raw.title.trim();
        rows.push({
          id,
          title: title || "Unreadable page " + id.slice(-6),
          editedAt: -Infinity,
          problem: error.message,
        });
      }
    }
    return rows;
  });
}

export async function findEntry(table: Tables, id: string): Promise<Entry | undefined> {
  const raw: unknown = await request(table("catalogue").get(id));
  return raw === undefined ? undefined : readEntry(id, raw);
}

export async function ownedEntry(table: Tables, id: string, token: string, now: () => number) {
  const [entry, writer]: [Entry | undefined, Writer | undefined] = await Promise.all([
    findEntry(table, id),
    request(table("writers").get(id)),
  ]);
  requireCurrent(writer?.token === token && writer.expiresAt > now());
  return entry;
}
