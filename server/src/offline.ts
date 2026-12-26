/// <reference lib="webworker" />

// The service prefixes this file with an exact list and integrity hashes
// from the build it serves. Never cache arbitrary navigation or API replies.
declare const shell: { version: string; files: Record<string, string> };
const worker = globalThis as unknown as ServiceWorkerGlobalScope;
const prefix = "notesense-shell-";
const name = prefix + shell.version;
worker.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(name);
      try {
        await cache.addAll(
          Object.entries(shell.files).map(
            ([path, hash]) =>
              new Request(path, {
                integrity: "sha256-" + hash,
                cache: "reload",
                credentials: "omit",
                redirect: "error",
              }),
          ),
        );
      } catch (error) {
        await caches.delete(name);
        throw error;
      }
    })(),
  );
});
worker.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      for (const key of await caches.keys())
        if (key.startsWith(prefix) && key !== name) await caches.delete(key);
      await worker.clients.claim();
    })(),
  );
});
worker.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);
  const path = url.pathname === "/index.html" ? "/" : url.pathname;
  if (
    request.method !== "GET" ||
    url.origin !== worker.location.origin ||
    url.search ||
    !Object.hasOwn(shell.files, path)
  )
    return;
  event.respondWith(
    caches.open(name).then(async (cache) => (await cache.match(path)) ?? fetch(request)),
  );
});
export {};
