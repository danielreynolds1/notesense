import assert from "node:assert/strict";
import { summarize, trace } from "./searchTrace.mjs";

export async function cancelled(driver, page, step) {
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
          (r) => r.url().endsWith("/api/v2/search") && r.postDataJSON().query === "zz",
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
