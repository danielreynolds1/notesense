import { sameVersion, type Entry } from "../storage/catalogue";
import { expired, retention } from "../storage/trash";
import type { Library } from "./library";

const maxDelay = 2_147_483_647;
const retryDelay = 60_000;

export class Trash {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private sweeping = new Set<string>();

  constructor(private library: Library) {}

  private deleted() {
    return [...this.library.catalogue.values()].filter((row) => row.deletedAt !== null);
  }

  rows() {
    const now = this.library.now();
    return this.deleted()
      .filter((row) => !expired(row, now))
      .sort((a, b) => b.deletedAt! - a.deletedAt!);
  }

  schedule() {
    this.stop();
    const { store, catalogue, now, changed } = this.library;
    if (!store || this.library.owner) return;
    const time = now();
    let delay = Infinity;
    for (const row of this.deleted()) {
      if (expired(row, time)) {
        delay = Math.min(delay, retryDelay);
        if (this.sweeping.has(row.id)) continue;
        this.sweeping.add(row.id);
        void store
          .purge(row)
          .then((removed) => {
            if (removed && sameVersion(catalogue.get(row.id), row)) catalogue.delete(row.id);
          })
          .catch(() => {
            // The row is already hidden. Retry the conditional purge on the
            // next sweep, including when the app returns to the foreground.
          })
          .finally(() => this.sweeping.delete(row.id));
      } else delay = Math.min(delay, row.deletedAt! + retention - time);
    }
    if (Number.isFinite(delay))
      this.timer = setTimeout(
        () => {
          this.schedule();
          changed();
        },
        Math.min(delay, maxDelay),
      );
  }

  stop() {
    clearTimeout(this.timer);
  }

  async restore(row: Entry) {
    const { store, now, catalogue } = this.library;
    if (!store) return;
    if (expired(row, now())) {
      this.schedule();
      throw new Error("This page has reached its 30-day expiry.");
    }
    const { owner } = await store.claim(row.id);
    if (!owner) throw new Error("Another tab is using this page. Try restoring again.");
    try {
      const restored = await store.trash(row, owner.token, "restore");
      catalogue.set(row.id, restored);
      this.schedule();
    } finally {
      await owner.release().catch(() => {});
    }
  }
}
