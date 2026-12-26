import { materialise } from "../../web/src/sync/content";
import { ensure } from "./contract";
import { transaction, type Db } from "./database";
import { extract } from "./extract";
import { verifyEdition } from "./objects";
import { current, payloads, readManifest } from "./pages";
import { project, rebuildIndex } from "./projection";

export function integrity(db: Db) {
  ensure(db.prepare("PRAGMA quick_check").get()?.quick_check === "ok", "unavailable");
  ensure(!db.prepare("PRAGMA foreign_key_check").get(), "unavailable");
}

// Called only on isolated copies. Walk both content slots and every immutable
// edition, including those on a page still within its recovery window.
export async function verifyPages(db: Db, rebuild = false) {
  integrity(db);
  if (rebuild) {
    // A missing posting must not cause a delete trigger to fail during repair.
    rebuildIndex(db);
    db.exec("DELETE FROM fragments; DELETE FROM anchors");
  }
  const pages = db.prepare("SELECT id FROM pages ORDER BY id").all();
  const assets = db.prepare("SELECT count(*) AS n FROM resources WHERE published=?");
  const count = db.prepare("SELECT count(*) AS n FROM editions WHERE page=?");
  const anchor = db.prepare("INSERT INTO anchors VALUES(?,?,?,?)");
  let objects = 0;
  for (const row of pages) {
    const id = String(row.id);
    const head = current(db, id)!;
    ensure(head.revision > 0 && head.generation > 0, "unavailable");
    const manifest = readManifest(db, id, head.revision);
    ensure(manifest.title === head.title && manifest.page.id === id, "unavailable");
    const editions = manifest.page.background;
    ensure(count.get(id)!.n === editions.length, "unavailable");
    const verified = editions.map((edition) => verifyEdition(db, id, edition, null));
    const total = verified.reduce((n, file) => n + file.uploads.length, 0);
    ensure(assets.get(id)!.n === total, "unavailable");
    objects += total;
    const revisions = verified.map(({ revision }) => revision);
    const items = payloads(db, manifest);
    materialise(manifest, items, revisions);
    if (head.revision > 1) {
      const previous = readManifest(db, id, head.revision - 1);
      ensure(previous.page.id === id, "unavailable");
      materialise(
        previous,
        payloads(db, previous),
        revisions.slice(0, previous.page.background.length),
      );
    }
    if (rebuild) {
      const latest = revisions.at(-1);
      const blocks = latest && head.expiresAt === null ? await extract(latest) : undefined;
      transaction(db, () => {
        for (const edition of revisions)
          for (const region of edition.layout.regions)
            anchor.run(id, edition.id, region.key, JSON.stringify(region.bounds));
        if (head.expiresAt === null) project(db, manifest, items, blocks);
      });
    }
  }
  if (rebuild) rebuildIndex(db);
  return { pages: pages.length, objects };
}
