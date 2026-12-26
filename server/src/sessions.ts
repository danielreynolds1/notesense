import type { Account } from "../../web/src/sync/protocol";
import { transaction, type Db } from "./database";

export type Attempt = { state: string; nonce: string; verifier: string; callback: string };
export const attemptSeconds = 300;
export const sessionSeconds = 7 * 24 * 60 * 60;

export const sessions = {
  remember(db: Db, hash: string, attempt: Attempt, now: number) {
    db.prepare("DELETE FROM attempts WHERE expires<=?").run(now);
    db.prepare("INSERT INTO attempts VALUES(?,?,?,?,?,?)").run(
      hash,
      attempt.state,
      attempt.nonce,
      attempt.verifier,
      attempt.callback,
      now + attemptSeconds * 1000,
    );
  },
  consume(db: Db, hash: string, now: number) {
    const row = db.prepare("DELETE FROM attempts WHERE hash=? RETURNING *").get(hash);
    if (!row || Number(row.expires) <= now) return null;
    return {
      state: String(row.state),
      nonce: String(row.nonce),
      verifier: String(row.verifier),
      callback: String(row.callback),
    };
  },
  rotate(db: Db, old: string, hash: string, account: Account, now: number) {
    transaction(db, () => {
      db.prepare("DELETE FROM sessions WHERE hash=? OR expires<=?").run(old, now);
      db.prepare("INSERT INTO sessions VALUES(?,?,?,?,?,?,?)").run(
        hash,
        account.owner,
        account.label,
        account.epoch,
        account.context,
        account.csrf,
        now + sessionSeconds * 1000,
      );
    });
  },
  session(db: Db, hash: string, now: number) {
    return db
      .prepare("SELECT owner,label,epoch,context,csrf FROM sessions WHERE hash=? AND expires>?")
      .get(hash, now) as Account | undefined;
  },
  revoke(db: Db, hash: string, context: string) {
    db.prepare("DELETE FROM sessions WHERE hash=? AND context=?").run(hash, context);
  },
};
