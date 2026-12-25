import { onTestFinished } from "vitest";
import { Library } from "../../src/library/library";
import type { Page } from "../../src/model/page";
import { localStore } from "../../src/storage/local";
import { savePage, type Snapshot } from "../../src/storage/pages";
import { claimPage } from "../../src/storage/writers";
import { newId } from "../../src/ui/newId";
import { mixedPage } from "../fixtures/mixed";
import { testDatabase } from "./database";

export async function savedPages(now = Date.now) {
  const db = await testDatabase();
  const store = localStore(db, newId, now);
  const library = new Library(async () => store, newId, now);
  onTestFinished(() => library.close());
  async function seed(id: string, titles: string[], page: Page = mixedPage()) {
    const token = newId();
    const { owner } = await claimPage(db, id, token, now);
    let base: Snapshot | null = null;
    try {
      for (const title of titles) {
        base = await savePage(
          db,
          { base, token, page: { ...page, id }, title, editedAt: now(), writeId: newId() },
          now,
        );
      }
      return base!;
    } finally {
      await owner?.release();
    }
  }
  return { db, store, library, seed };
}
