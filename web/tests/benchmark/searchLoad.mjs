import assert from "node:assert/strict";
import { summarize, trace } from "./searchTrace.mjs";

export async function cancelled({ driver, page }, step) {
  const failed = new Set();
  const obsolete = new Set();
  const count = (request) => {
    if (obsolete.has(request)) failed.add(request);
  };
  page.on("requestfailed", count);
  try {
    const samples = await trace(driver.cdp, async () => {
      const hits = [];
      for (let i = 0; i < 10; i++) {
        const sent = page.waitForRequest(
          (r) => r.url().endsWith("/api/v1/search") && r.postDataJSON().query === "zz",
        );
        await page.getByRole("searchbox").fill("zz");
        obsolete.add(await sent);
        hits.push(await driver.type(...step));
      }
      return hits;
    });
    assert.equal(failed.size, 10, "Every in-flight obsolete query must be aborted");
    return { aborted: failed.size, ...summarize(samples) };
  } finally {
    page.off("requestfailed", count);
  }
}

export async function concurrent({ driver, db, page, account }, step) {
  const initial = db.prepare("SELECT version FROM pages WHERE id='p00001'").get().version;
  // Use the live authenticated write endpoint and authorisation context.
  // The chosen white page and the measured match set are independent.
  await page.evaluate(
    ({ initial, account }) => {
      window.writing = true;
      window.writes = (async () => {
        let base = initial,
          n = 0;
        while (window.writing && n < 200) {
          const response = await fetch("/api/v1/pages/p00001", {
            method: "PATCH",
            cache: "no-store",
            credentials: "same-origin",
            headers: {
              "Content-Type": "application/json",
              "X-Owner": account.owner,
              "X-Context": account.context,
              "X-CSRF": account.csrf,
              "X-Epoch": account.epoch,
              "X-Mutation": crypto.randomUUID(),
              "If-Match": '"' + base + '"',
            },
            body: JSON.stringify({ formatVersion: 1, title: "Sync load " + ++n, layers: [] }),
          });
          if (!response.ok) return { error: response.status, n };
          base = (await response.json()).version;
        }
        return { n, base };
      })();
    },
    { initial, account },
  );
  let writes, samples;
  try {
    samples = await driver.batch(Array.from({ length: 10 }, () => step));
  } finally {
    writes = await page.evaluate(() => {
      window.writing = false;
      return window.writes;
    });
  }
  assert.ok(!writes.error && writes.n >= 10, "The concurrent writer failed");
  assert.equal(
    db.prepare("SELECT version FROM pages WHERE id='p00001'").get().version,
    writes.base,
  );
  return { accepted: writes.n, ...summarize(samples) };
}
