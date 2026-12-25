import { StalePage } from "../../src/storage/catalogue";
import { openDatabase } from "../../src/storage/database";
import { readPage, savePage } from "../../src/storage/pages";
import { claimPage, type Ownership } from "../../src/storage/writers";
import { mixedPage } from "../fixtures/mixed";

const connected = openDatabase();
const owners = new Map<string, Ownership>();
Object.assign(window, {
  async openNote(id: string) {
    const db = await connected;
    const { entry, owner } = await claimPage(db, id, crypto.randomUUID());
    if (owner) owners.set(id, owner);
    return { editable: !!owner, title: entry ? (await readPage(db, id)).title : null };
  },
  async editNote(id: string, title: string) {
    const db = await connected;
    const owner = owners.get(id)!;
    const existing = await readPage(db, id).catch((error) => {
      if (error instanceof StalePage) return null;
      throw error;
    });
    const page = existing?.page ?? { ...mixedPage(), id };
    const saved = await savePage(db, {
      token: owner.token,
      base: existing,
      title,
      page,
      editedAt: Date.now(),
      writeId: crypto.randomUUID(),
    });
    return saved.revision;
  },
  async leaveNote(id: string) {
    await owners.get(id)?.release();
    owners.delete(id);
  },
});
