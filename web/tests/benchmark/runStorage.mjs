import { chromium } from "playwright";
import { environment, percentiles, round } from "./harness.mjs";
import { originHarness } from "./origin.mjs";

const browser = await chromium.launch();
try {
  environment(browser);
  const open = await originHarness(await browser.newContext(), "storage.ts");
  const tab = await open();
  for (const mode of ["full", "incremental"]) {
    const { bytes, initial, initialWrites, retained, samples } = await tab.evaluate(
      (mode) => window.benchmark(mode, 20),
      mode,
    );
    console.log(
      mode,
      JSON.stringify({
        bytes,
        initialWrites,
        retained,
        initialMs: round(initial.complete),
        ...Object.fromEntries(
          ["draw", "visibility", "erase", "reopen"].map((action) => {
            const rows = samples.filter((row) => row.action === action);
            return [
              action,
              {
                writes: rows[0].writes,
                start: percentiles(rows.map((row) => row.start)),
                complete: percentiles(rows.map((row) => row.complete)),
                event: percentiles(rows.map((row) => row.event)),
              },
            ];
          }),
        ),
      }),
    );
  }
} finally {
  await browser.close();
}
