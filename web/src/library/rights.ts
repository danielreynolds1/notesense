import { renewalMs, type Ownership } from "../storage/writers";

// A page can outlive its mounted editor while a write is pending or failed.
export function holdRights(owner: Ownership, lost: () => void) {
  let closed = false;
  let checking: Promise<boolean> | undefined;
  const timer = setInterval(() => void check(), renewalMs);

  function check() {
    if (closed) return Promise.resolve(false);
    checking ??= owner
      .renew()
      .catch(() => owner.current())
      .then((ok) => {
        checking = undefined;
        if (!ok && !closed) {
          void release();
          lost();
        }
        return ok && !closed;
      });
    return checking;
  }

  async function release() {
    if (closed) return;
    closed = true;
    clearInterval(timer);
    // If the connection closed, expiry or a new Web Lock owner clears the row.
    await owner.release().catch(() => {});
  }

  return {
    token: owner.token,
    current: () => !closed && owner.current(),
    check,
    release,
    releaseIfIdle(active: boolean, outstanding: boolean) {
      return active || outstanding ? undefined : release();
    },
  };
}

export type Rights = ReturnType<typeof holdRights>;
