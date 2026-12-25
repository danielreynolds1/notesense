import { onTestFinished } from "vitest";
import { openDatabase, request } from "../../src/storage/database";

export async function testDatabase(disconnected?: () => void) {
  const name = "test-" + crypto.randomUUID();
  const db = await openDatabase(name, disconnected);
  onTestFinished(async () => {
    db.close();
    await request(indexedDB.deleteDatabase(name));
  });
  return db;
}
