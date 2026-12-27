import test from "node:test";
import assert from "node:assert/strict";
import { seedRepository, expected } from "../../../server/dist/tests/workload.js";
import {
  add,
  analyses,
  api,
  browse,
  button,
  canvas,
  correction,
  launch,
  listReady,
  openReport,
  row,
  rows,
  search,
  title,
  write,
} from "./fixture.mjs";

const seed = (database, history) => seedRepository(database, history, 100, 30);
const input = (page) =>
  page.getByRole("searchbox", { name: "Search titles, typed notes and reports" });
const ids = (page) => rows(page).evaluateAll((nodes) => nodes.map((el) => el.dataset.pageId));
const reading = (page) => page.locator("body").innerText();
const active = async (page, id) =>
  page.waitForFunction(
    (key) => document.activeElement.closest("[data-page-id]")?.dataset.pageId === key,
    id,
  );
const notes = [
  ["p00042", "note", null, "Dolphin confidential"],
  expected[0],
  ["p00027", "note", null, "Dolphin confidential"],
  expected[2],
];

test("authorised title, typed infix, HTML and Markdown hits have exact excerpts for Sam, Mei, both and Jo", async (t) => {
  const app = await launch(t, { seed });
  for (const [name, hits] of [
    ["Sam", [expected[0], expected[1], expected[3]]],
    ["Mei", notes],
    ["Both", expected],
    ["Jo", []],
  ]) {
    const { page } = await app.signed(name);
    await input(page).waitFor();
    assert.deepEqual(await search(page, "Dolphin"), hits);
    assert.deepEqual(await search(page, " oLpH "), hits);
    if (name === "Jo") {
      assert.match(await reading(page), /No matching pages/);
      assert.doesNotMatch(await reading(page), /confidential|Study Dolphin|sightings/);
    } else {
      assert.match(
        await row(page, "p00037").innerText(),
        /Test report 37.*R-0037 · p00037 · Report · Revision first.*Study Dolphin today/s,
      );
      if (name === "Both") {
        assert.match(await row(page, "p00013").innerText(), /Typed note/);
        assert.match(await row(page, "p00004").innerText(), /Title/);
      }
      if (name !== "Mei") assert.doesNotMatch(await reading(page), /confidential/);
    }
  }
});

test("keyboard continuation and return focus use live permissions and drop denied rows on cursor invalidation", async (t) => {
  const app = await launch(t, { seed });
  const { page } = await app.signed("Both");
  await search(page, "test report");
  const expected = Array.from({ length: 40 }, (_, i) => "p" + String(100 - i).padStart(5, "0"));
  assert.deepEqual(await ids(page), expected.slice(0, 20));
  const next = button(page, "Next pages");
  await next.press("Enter");
  await active(page, expected[20]);
  assert.deepEqual(await ids(page), expected);
  await row(page, expected[24]).press("Enter");
  await canvas(page).waitFor();
  await button(page, /^Analyses, /).press("Enter");
  await active(page, expected[24]);
  assert.deepEqual(await ids(page), expected);
  const cursor = page.waitForResponse(
    (r) => r.url().endsWith("/search") && r.request().postDataJSON().after,
  );
  app.dir.groups.Both = [];
  await next.press("Space");
  assert.equal((await cursor).status(), 409);
  await page.getByText("No matching pages").waitFor();
  assert.deepEqual(await ids(page), []);
  assert.doesNotMatch(await reading(page), /Test report|R-0076/);
  assert.deepEqual(await api(page, "/pages/" + expected[24]), {
    status: 404,
    body: { code: "missing" },
  });
});

async function pending(page, value) {
  const started = Promise.withResolvers(),
    release = Promise.withResolvers(),
    finished = Promise.withResolvers();
  await page.route(
    "**/search",
    async (route) => {
      const response = await route.fetch();
      started.resolve(await response.json());
      await release.promise;
      try {
        await route.fulfill({ response });
      } finally {
        finished.resolve();
      }
    },
    { times: 1 },
  );
  await input(page).fill(value);
  const reply = await started.promise;
  assert.equal(reply.rows[0].excerpt, "Dolphin confidential");
  await page.getByText("Searching…").waitFor();
  return async () => {
    release.resolve();
    await finished.promise;
  };
}
test("late private matches cannot survive replacement, switching source, or another session", async (t) => {
  const app = await launch(t, { seed });
  const { page } = await app.signed("Mei");
  const aborted = page.waitForEvent(
    "requestfailed",
    (r) => r.url().endsWith("/search") && r.postDataJSON().query === "confidential",
  );
  const earlier = await pending(page, "confidential");
  assert.deepEqual(await search(page, "Study Dolphin"), [expected[0]]);
  await earlier();
  await aborted;
  assert.deepEqual(await ids(page), ["p00037"]);
  assert.doesNotMatch(await reading(page), /confidential/);
  const local = await pending(page, "confidential");
  await button(page, "This browser").click();
  await title(page).waitFor();
  await local();
  assert.doesNotMatch(await reading(page), /Dolphin|Mei|confidential/);
  await analyses(page);
  await listReady(page);
  assert.equal(await input(page).inputValue(), "");
  const previous = await pending(page, "confidential");
  await button(page, "Sign out").click();
  await button(page, "Sign in").waitFor();
  await app.login(page, "Sam");
  await previous();
  assert.equal(await input(page).inputValue(), "");
  assert.doesNotMatch(await reading(page), /confidential|Mei/);
  assert.deepEqual(await search(page, "Dolphin"), [expected[0], expected[1], expected[3]]);
  assert.doesNotMatch(await reading(page), /confidential/);
});

test("connection failure is distinct from a completed empty search and recovery rechecks access", async (t) => {
  const app = await launch(t, { seed });
  const { page } = await app.signed("Mei");
  assert.deepEqual(await search(page, "confidential"), [notes[0], notes[2]]);
  await page.route("**/search", (route) => route.abort(), { times: 1 });
  await input(page).fill("Study Dolphin");
  await button(page, "Reconnect").waitFor();
  assert.match(await reading(page), /Analyses unavailable/);
  assert.doesNotMatch(await reading(page), /No matching pages|Dolphin|Mei|confidential/);
  app.dir.groups.Mei = [];
  await button(page, "Reconnect").click();
  await page.getByText("No matching pages").waitFor();
  assert.equal(await input(page).inputValue(), "Study Dolphin");
  assert.deepEqual(await ids(page), []);
  assert.deepEqual(await search(page, "Dolphin"), []);
});

test("literal search renders typed markup as text and excludes drafts and deleted text", async (t) => {
  const app = await launch(t);
  await app.install();
  const { page } = await app.signed();
  const mei = (await app.signed("Mei")).page;
  const attempts = [];
  for (const tab of [page, mei])
    tab.on("request", (req) => {
      if (req.url().includes("never-load")) attempts.push(req.url());
    });
  const markup = '<img src="/never-load" onerror="window.ran=true"> Café 20% * Dolphin';
  await openReport(page);
  await add(page);
  await write(page, markup, 0.25, 0.3, false);
  assert.deepEqual(await search(mei, "never-load"), []);
  await page.keyboard.press("Escape");
  await page.getByText("Saved to repository").waitFor();
  await browse(page);
  for (const tab of [page, mei]) {
    for (const term of ["  CAFÉ ", "never-load", "Cafe\u0301", "%", "*", "olph", '"']) {
      assert.deepEqual(
        await search(tab, term),
        [["vib", "note", null, markup]],
        term + " from " + (tab === mei ? "Mei" : "Sam"),
      );
      assert.equal(await tab.locator("[data-excerpt] img").count(), 0);
      assert.equal(await tab.evaluate(() => window.ran), undefined);
    }
  }
  assert.deepEqual(attempts, []);
  await openReport(page);
  await button(page, "Undo").click();
  await page.getByText("Saved to repository").waitFor();
  await browse(page);
  assert.deepEqual(await search(page, "never-load"), []);
  assert.deepEqual(await search(mei, "Dolphin"), []);
});

test("a correction between search and open discards the obsolete match before display", async (t) => {
  const app = await launch(t);
  await app.install();
  const { page } = await app.signed();
  const [hit] = await search(page, "occurred at 60 s");
  assert.equal(hit[1], "report");
  const latest = await app.publish(await correction());
  await row(page).press("Enter");
  await page.getByText("Report corrected. Search results updated.").waitFor();
  await page.getByText("No matching pages").waitFor();
  assert.equal(await canvas(page).count(), 0);
  const [match] = await search(page, "occurred at 120 s");
  assert.equal(match[2], latest.revision);
  await input(page).press("Enter");
  await canvas(page).waitFor();
  assert.equal(await page.getByLabel("Background revision").inputValue(), latest.revision);
});
