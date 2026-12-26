import assert from "node:assert/strict";
import { test } from "node:test";
import {
  launch,
  signed,
  openPanel,
  button,
  rename,
  current,
  synced,
  readRows,
  title,
} from "./fixture.mjs";

for (const touch of [true, false])
  for (const keep of [true, false])
    test(
      "two devices resolve after restart by " +
        (keep ? "keeping a copy" : "confirmed discard") +
        (touch ? " with touch" : " with the keyboard"),
      async (t) => {
        const { device } = await launch(t);
        const laptop = await signed(device);
        await rename(laptop.page, "Lecture");
        await synced(laptop.page);
        const { page, context, name } = await signed(() =>
          device({ viewport: { width: 320, height: 650 }, hasTouch: true }),
        );
        await openPanel(page);
        await current(page, "Lecture");
        await synced(page);
        await context.setOffline(true);
        await rename(page, "My unsent notes");
        await rename(laptop.page, "Their published notes");
        await synced(laptop.page);
        await context.setOffline(false);
        await button(page, /^Save details, Saved locally, Review conflict/).waitFor();
        await openPanel(page);
        const review = button(page, "Review conflict for My unsent notes");
        await review.waitFor();
        await page.reload();
        await title(page).waitFor();
        await openPanel(page);
        const dialog = page.getByRole("dialog", { name: "Review conflict", exact: true });
        const press = async (locator) => {
          if (touch) await locator.tap();
          else {
            await locator.focus();
            await page.keyboard.press("Enter");
          }
        };
        await press(review);
        await dialog.waitFor();
        assert.match(await dialog.innerText(), /Account · Their published notes/);
        assert.match(await dialog.innerText(), /Save ID/);
        assert.equal(await dialog.evaluate((d) => d.scrollWidth <= d.clientWidth), true);
        const focus = () => page.evaluate(() => document.activeElement.innerText);
        assert.equal(await focus(), "Cancel");
        await press(button(page, "Discard my changes"));
        assert.equal(await focus(), "Cancel");
        if (touch) await button(page, "Cancel").tap();
        else await page.keyboard.press("Escape");
        await dialog.waitFor({ state: "hidden" });
        assert.equal((await readRows(page, name, "conflicts")).length, 1);
        assert.equal(await page.getByRole("searchbox").isVisible(), true);
        await press(review);
        if (keep) await press(button(page, "Keep my work as a new page"));
        else {
          await press(button(page, "Discard my changes"));
          await press(button(page, "Confirm discard"));
        }
        await button(
          page,
          "Pages, " + (keep ? "My unsent notes (copy)" : "Their published notes"),
        ).waitFor();
        await synced(page);
        const entries = await readRows(page, name, "catalogue");
        assert.equal(entries.length, keep ? 2 : 1);
        assert.equal((await readRows(page, name, "conflicts")).length, 0);
        assert.equal((await readRows(page, name, "pending")).length, 0);
        assert.ok(entries.every((row) => row.current === 1 && !row.previous));
        await button(laptop.page, "Pages, Their published notes").waitFor();
      },
    );
