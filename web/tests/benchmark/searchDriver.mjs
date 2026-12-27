import assert from "node:assert/strict";
import { assertResults, reference, trace } from "./searchTrace.mjs";
import { button } from "../connected/fixture.mjs";

// Installed by the test in the unmodified production page. A mutation records
// membership, never the end time. The trace reader verifies actual presentation.
function arm({ query, id, inputDelay, paintDelay, continuation }) {
  const input = document.querySelector("input[type=search]");
  const list = document.querySelector("ul[data-search-generation]");
  if (!list || !input || document.hidden) throw new Error("Search must be in the foreground");
  const before = Number(list.dataset.searchGeneration);
  const name = (stage) => "ns-search-" + id + "-" + stage;
  const pause = (ms) => {
    const end = performance.now() + ms;
    while (performance.now() < end) {
      /* calibration only */
    }
  };
  const read = () =>
    Array.from(list.children, (element) => [
      element.dataset.pageId,
      element.dataset.field,
      element.dataset.revision ?? null,
      element.querySelector("[data-excerpt]")?.textContent,
    ]);
  const startRows = read();
  performance.clearResourceTimings();
  let start,
    target,
    rows,
    generation,
    loading = false,
    obsolete = false;
  const result = Promise.withResolvers();
  const eventName = continuation ? "click" : "input";
  const begin = (e) => {
    if (!e.isTrusted || input.value !== query || start !== undefined) return;
    start = e.timeStamp;
    performance.mark(name("input"), { startTime: start });
    pause(inputDelay);
  };
  const cleanup = () => {
    clearTimeout(timeout);
    observer.disconnect();
    document.removeEventListener(eventName, begin, true);
  };
  const finish = () => {
    cleanup();
    const requests = performance
      .getEntriesByName(location.origin + "/api/v2/search", "resource")
      // Aborted prefixes can also have a Resource Timing entry. Require a
      // single successful transfer as well as the exact final POST below.
      .filter((r) => r.startTime >= start - 0.1 && r.responseStatus === 200);
    const request = requests.at(-1);
    const durations = Object.fromEntries(
      request?.serverTiming.map((e) => [e.name, e.duration]) ?? [],
    );
    const rect = { top: 0, bottom: innerHeight };
    const visible = Array.from(list.children, (el) => {
      const r = el.getBoundingClientRect();
      return r.top < rect.bottom && r.bottom > rect.top && r.width > 0 && r.height > 0;
    });
    result.resolve({
      id,
      query,
      rows,
      visible,
      status: list.dataset.searchState,
      before,
      generation,
      inputGeneration: target,
      finalGeneration: Number(list.dataset.searchGeneration),
      finalValue: input.value,
      continuation,
      obsolete,
      requests: requests.length,
      delay: request?.startTime - start,
      request: request?.duration,
      directory: durations.directory,
      queue: durations.queue,
      database: durations.database,
      secondary: durations.secondary,
      fallback: durations.fallback,
      service: durations.service,
      bytes: request?.encodedBodySize,
      transfer: request?.transferSize,
    });
  };
  const observer = new MutationObserver(() => {
    if (start === undefined) return;
    const state = list.dataset.searchState;
    const serial = Number(list.dataset.searchGeneration);
    if (rows) {
      if (
        !obsolete &&
        (serial !== generation ||
          state !== "online" ||
          JSON.stringify(rows) !== JSON.stringify(read()))
      ) {
        performance.mark(name("obsolete"));
        obsolete = true;
      }
      return;
    }
    if (input.value !== query) return;
    if (state === "loading") {
      loading = true;
      target = serial;
      return;
    }
    if (!loading || state !== "online") return;
    generation = serial;
    rows = read();
    if (continuation && JSON.stringify(startRows) === JSON.stringify(rows)) {
      cleanup();
      result.reject(new Error("Page failed to advance"));
      return;
    }
    performance.mark(name("ready-" + serial));
    pause(paintDelay);
    // Keep the same result in place across rendering opportunities. Neither
    // callback contributes a timestamp to the latency calculation.
    requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(finish, 32)));
  });
  const timeout = setTimeout(() => {
    cleanup();
    result.reject(new Error("Timed out waiting for " + query + " · " + list.dataset.searchState));
  }, 5000);
  observer.observe(list, { subtree: true, attributes: true, childList: true, characterData: true });
  document.addEventListener(eventName, begin, true);
  if (!continuation) {
    input.focus();
    input.select();
  }
  window.searchTrial = result.promise;
}

export async function profile(page, engine, link) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Network.enable");
  await cdp.send("Network.setCacheDisabled", { cacheDisabled: true });
  await cdp.send("Network.emulateNetworkConditions", { ...reference, latency: 0 });
  const network = link.network;
  await page.bringToFront();
  await page.locator("ul[data-search-state=online]").waitFor({ state: "attached" });
  let serial = 0;
  async function type(
    query,
    expected,
    { inputDelay = 0, paintDelay = 0, continuation = false } = {},
  ) {
    const id = ++serial;
    const issued = [];
    const observe = (r) => {
      if (r.url().endsWith("/api/v2/search")) issued.push(r.postDataJSON().query);
    };
    page.on("request", observe);
    let sample;
    try {
      await page.evaluate(arm, { id, query, inputDelay, paintDelay, continuation });
      if (continuation) await button(page, "Next pages").press("Enter");
      else await page.keyboard.type(query);
      sample = await page.evaluate(() => window.searchTrial);
    } finally {
      page.off("request", observe);
    }
    assert.equal(
      issued.filter((q) => q === query).length,
      1,
      "The final query must go to the service exactly once",
    );
    try {
      assertResults(sample, expected, engine);
      assert.equal(sample.obsolete, false);
    } catch (cause) {
      throw new Error("Unexpected trial " + JSON.stringify({ issued, sample }), { cause });
    }
    assert.ok(
      sample.visible.slice(0, expected.length <= 4 ? expected.length : 1).every(Boolean),
      "Leading matches must be visible for " + query + " " + JSON.stringify(sample.visible),
    );
    return sample;
  }
  const batch = (steps) =>
    trace(cdp, async () => {
      const samples = [];
      for (const args of steps) samples.push(await type(...args));
      return samples;
    });
  const one = async (...args) => (await batch([args]))[0];
  return { network, type, batch, one, cdp };
}
