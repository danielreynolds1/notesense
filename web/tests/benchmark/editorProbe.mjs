// The built app receives real editor events. The probe only observes its
// document transactions. It does not delay, replace or resolve any requests.
export function attachProbe() {
  const surface = document.querySelector('[role="application"]');
  const { x, y, width, height } = surface.getBoundingClientRect();
  if (width !== 840 || height !== 600) throw new Error("Unexpected canvas size");
  surface.setPointerCapture = () => {};
  function pointer(type, n = 0) {
    surface.dispatchEvent(
      new PointerEvent(type, {
        isPrimary: true,
        bubbles: true,
        button: 0,
        pointerId: 1,
        pointerType: "pen",
        clientX: x + 10 + (n % 100) * 8,
        clientY: y + 10,
      }),
    );
  }
  const frame = () =>
    new Promise((resolve) => requestAnimationFrame(() => resolve(performance.now())));
  const paint = () => document.querySelectorAll("[data-stroke-id]").length;
  const control = (name) => document.querySelector('button[aria-label="' + name + '"]');
  const transaction = IDBDatabase.prototype.transaction;
  const add = IDBObjectStore.prototype.add;
  let writes = 0,
    commits = 0,
    onWrite;
  IDBObjectStore.prototype.add = function (...args) {
    if (this.name === "items") writes++;
    return add.apply(this, args);
  };
  IDBDatabase.prototype.transaction = function (...args) {
    const tx = transaction.apply(this, args);
    if (tx.mode === "readwrite" && tx.objectStoreNames.contains("revisions")) {
      const start = performance.now();
      tx.addEventListener("complete", () => {
        commits++;
        onWrite?.(start, performance.now());
      });
    }
    return tx;
  };
  async function sample(action) {
    await frame();
    if (action !== "visibility") pointer("pointerdown");
    const before = writes;
    const channel = new MessageChannel();
    const event = new Promise((resolve) => {
      channel.port1.onmessage = () => resolve(performance.now());
      channel.port2.postMessage(null);
    });
    const result = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error("No save for " + action)), 5000);
      onWrite = (start, complete) => {
        clearTimeout(timeout);
        onWrite = undefined;
        resolve({ start, complete });
      };
    });
    const begin = performance.now();
    if (action === "visibility") (control("Hide Review") ?? control("Show Review")).click();
    else pointer("pointerup");
    const [presented, queued, { start, complete }] = await Promise.all([frame(), event, result]);
    channel.port1.close();
    channel.port2.close();
    return {
      writes: writes - before,
      start: start - begin,
      complete: complete - begin,
      event: queued - begin,
      frame: presented - begin,
      count: paint(),
    };
  }
  async function burst() {
    const before = { writes, commits };
    const intervals = [];
    for (let i = 0; i < 12; i++) {
      const start = await frame();
      for (let n = 0; n < 10; n++) {
        pointer("pointerdown", i * 10 + n);
        pointer("pointerup", i * 10 + n);
      }
      intervals.push(performance.now() - start);
    }
    for (let n = 0; n < 180; n++) {
      await frame();
      if (control("Save details, Saved locally"))
        return {
          writes: writes - before.writes,
          commits: commits - before.commits,
          intervals,
          count: paint(),
        };
    }
    throw new Error("Burst did not settle");
  }
  Object.assign(window, { sample, burst });
}
