import { requireCurrent, sameVersion } from "../storage/catalogue";
import { savePage, type Snapshot } from "../storage/pages";
import { queueSave } from "../sync/queue";
import type { Client } from "../sync/client";
import type { Library } from "./library";

export type Selection = { visit: number; source: Snapshot; context: string };
export type Outcome = "collision" | "changed" | "copied" | "unavailable";

export async function copySaved(
  browser: Library,
  account: Library,
  client: Client,
  { visit, source, context }: Selection,
  fresh: boolean,
  selected: () => boolean,
): Promise<Outcome> {
  const allowed = () =>
    selected() &&
    client.current() &&
    client.account.owner === account.owner &&
    client.account.context === context &&
    browser.canManage(visit, source);
  const from = browser.store;
  if (!from || !allowed()) return "changed";
  const id = fresh ? account.nextId() : source.entry.id;
  const availability = await client.request<{ available: boolean }>(
    "/pages/" + encodeURIComponent(id) + "/availability",
  );
  if (!allowed()) return "changed";
  if (!availability.available) return "collision";
  await account.start();
  const store = account.store;
  if (!store?.database) return "unavailable";
  const { owner, entry } = await store.claim(id);
  if (!owner) return "collision";
  try {
    if (entry) return "collision";
    const saved = await from.read(source.entry.id);
    if (!allowed() || !sameVersion(saved.entry, source.entry) || saved.recovery) return "changed";
    // Claiming the source page for the entire confirmation prevents another
    // tab from substituting a different local save during the copy.
    await savePage(
      store.database,
      {
        base: null,
        page: { ...saved.page, id },
        title: saved.title,
        writeId: account.nextId(),
        token: owner.token,
        editedAt: account.now(),
      },
      account.now,
      async (table, row, outline) => {
        requireCurrent(allowed());
        await queueSave(table, row, outline, []);
        requireCurrent(allowed());
      },
    );
  } finally {
    await owner.release();
  }
  if (allowed()) {
    await account.refresh();
    account.remote?.local(id);
    await account.open(id);
  }
  return "copied";
}
