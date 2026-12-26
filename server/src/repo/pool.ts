import pg from "pg";
import { RepositoryError } from "../../../web/src/repository/protocol";
import { check } from "./contract";
import { reconcile } from "./journal";
import { config, meta, openStore, type Store } from "./store";
import { operations, type Settings } from "./operations";

type Method = (db: Store, ...args: never[]) => unknown;
type Params<F> = F extends (db: Store, ...args: infer P) => unknown ? P : never;
// Each lane has its own PostgreSQL connections and a bounded FIFO wait list.
// A long read or a burst of typeahead requests cannot take the writer's slot.
class Lane {
  private readonly pool: pg.Pool;
  private queued = 0;
  constructor(
    database: string,
    readOnly: boolean,
    private max: number,
    private limit: number,
  ) {
    const settings = config(database);
    this.pool = new pg.Pool({
      ...settings,
      max,
      options: settings.options + (readOnly ? " -c default_transaction_read_only=on" : ""),
    });
    // An idle connection failure is handled by pool eviction. Never log the
    // native error (including database name or statement detail).
    this.pool.on("error", () => {});
  }
  async run<F extends Method>(method: F, args: Params<F>): Promise<Awaited<ReturnType<F>>> {
    check(this.queued < this.limit + this.max, "busy");
    this.queued++;
    try {
      const db = await this.pool.connect();
      let destroy = false;
      try {
        return await (method as (db: Store, ...params: Params<F>) => ReturnType<F>)(db, ...args);
      } catch (e) {
        if (e instanceof RepositoryError) throw e;
        destroy = true;
        throw new RepositoryError("unavailable");
      } finally {
        db.release(destroy);
      }
    } finally {
      this.queued--;
    }
  }
  close() {
    return this.pool.end();
  }
}
export class RepositoryPool {
  private readonly methods;
  private readonly readers: Lane;
  private readonly writer: Lane;
  private constructor(
    readonly settings: Settings,
    readonly epoch: string,
    connections: number,
  ) {
    this.methods = operations(settings);
    this.readers = new Lane(settings.database, true, connections - 1, 128);
    this.writer = new Lane(settings.database, false, 1, 24);
  }
  static async start(settings: Settings, connections = 5) {
    check(Number.isInteger(connections) && connections >= 2 && connections <= 32);
    const { database, tenant, history, readOnly = false } = settings;
    const db = await openStore(database, tenant, readOnly ? "read" : "write");
    try {
      await reconcile(db, history, readOnly);
      return new RepositoryPool(settings, (await meta(db)).epoch, connections);
    } finally {
      await db.end();
    }
  }
  read<K extends keyof typeof this.methods.read>(
    key: K,
    ...args: Params<(typeof this.methods.read)[K]>
  ) {
    return this.readers.run(this.methods.read[key], args);
  }
  write<K extends keyof typeof this.methods.write>(
    key: K,
    ...args: Params<(typeof this.methods.write)[K]>
  ) {
    if (this.settings.readOnly) return Promise.reject(new RepositoryError("unavailable"));
    return this.writer.run(this.methods.write[key], args);
  }
  async close() {
    await Promise.all([this.readers.close(), this.writer.close()]);
  }
}
