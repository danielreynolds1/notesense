import { expect, onTestFinished, test, vi } from "vitest";
import { retryDelay } from "../../src/sync/account";
import { Client } from "../../src/sync/client";
import { lead, LostLease } from "../../src/sync/leader";
import { pull } from "../../src/sync/pull";
import { deliver } from "../../src/sync/push";
import { freeze, markSubmitted } from "../../src/sync/flight";
import { initialiseEpoch } from "../../src/sync/queue";
import { transact, request } from "../../src/storage/database";
import { createPage } from "../../src/model/page";
import { newId } from "../../src/ui/newId";
import { accountFixture, keys, queue } from "./accountFixture";
import { illustrated } from "../fixtures/documentPage";
import { deferred } from "../fixtures/library";
import type { Head } from "../../src/sync/protocol";

const guard = async () => {};
const active = (id: string, n = 1): Head => ({
  id,
  title: id,
  sequence: n,
  version: "v" + n,
  generation: 1,
  editedAt: n,
  expiresAt: null,
});
async function setup() {
  const fixture = await accountFixture();
  const client = new Client(
    { owner: fixture.owner, label: "Owner", epoch: "epoch", csrf: "csrf", context: "test" },
    () => true,
    vi.fn(),
  );
  const fetch = vi.spyOn(window, "fetch");
  onTestFinished(() => fetch.mockRestore());
  return { ...fixture, client, fetch };
}

test("an expired tab is fenced even while it holds an old response", async () => {
  const { db } = await accountFixture();
  let now = 10;
  const abort = new AbortController();
  const entered = deferred<void>(),
    resume = deferred<void>();
  const first = lead(
    db,
    "first",
    () => true,
    async (guard) => {
      entered.resolve();
      await resume.promise;
      await expect(transact(db, ["sync"], "readwrite", guard)).rejects.toThrow(LostLease);
    },
    abort.signal,
    null,
    () => now,
  );
  await entered.promise;
  const run = vi.fn(async () => {});
  expect(
    await lead(
      db,
      "next",
      () => true,
      run,
      abort.signal,
      null,
      () => now,
    ),
  ).toBe(false);
  now += 13000;
  expect(
    await lead(
      db,
      "next",
      () => true,
      run,
      abort.signal,
      null,
      () => now,
    ),
  ).toBe(true);
  resume.resolve();
  await first;
  expect(run).toHaveBeenCalledOnce();
});

test("an uncertain receipt is requested before a single byte is restaged and late replies are harmless", async () => {
  const { db, store, client, fetch } = await setup();
  const { owner } = await store.claim("p");
  const save = await store.save({
    base: null,
    title: "Test",
    page: createPage("p", "l", illustrated()),
    token: owner!.token,
    editedAt: 1,
    writeId: "request",
  });
  const first = await freeze(db, "p", newId);
  await markSubmitted(db, first!.request.command);
  const result = { ...active("p"), mutation: "request" };
  fetch.mockResolvedValueOnce(Response.json(result));
  await store.save({
    base: save,
    title: "Newer",
    page: save.page,
    token: owner!.token,
    editedAt: 2,
    writeId: "newer",
  });
  await owner!.release();
  expect(await deliver(db, client, "p", newId, guard)).toBe(true);
  expect(fetch).toHaveBeenCalledOnce();
  expect(fetch.mock.calls[0]![0]).toBe("/api/v1/pages/p");
  expect(fetch.mock.calls[0]![1]?.body).toBe(JSON.stringify(first!.request.patch));
  expect((await queue(db))!.operations[0]!.mutation).toBe("newer");
  expect((await freeze(db, "p", newId))?.request.command.base).toBe(result.version);
});

test("missing staged parts resume only after checking for a receipt", async () => {
  const { db, store, client, fetch } = await setup();
  const { owner } = await store.claim("p");
  await store.save({
    base: null,
    title: "Test",
    page: createPage("p", "l", illustrated()),
    token: owner!.token,
    editedAt: 1,
    writeId: "request",
  });
  await owner!.release();
  const flight = await freeze(db, "p", newId);
  const image = flight!.request.patch!.append![0]!.assets[0]!.file;
  await markSubmitted(db, flight!.request.command);
  const sent: string[] = [];
  let submitted = 0;
  fetch.mockImplementation(async (url, init) => {
    const path = String(url);
    if (path.endsWith("pages/p"))
      return submitted++ === 0
        ? Response.json({ code: "incomplete" }, { status: 409 })
        : Response.json({ ...active("p"), mutation: "request" });
    if (init!.method === "GET")
      return Response.json({ parts: [], complete: !path.includes(image.id) });
    sent.push(path);
    return Response.json({ complete: true, parts: [0] });
  });
  expect(await deliver(db, client, "p", newId, guard)).toBe(true);
  expect(fetch.mock.calls[0]![0]).toBe("/api/v1/pages/p");
  expect(sent).toHaveLength(1);
  expect(sent[0]).toContain(image.id + "/parts/0");
  expect(await queue(db)).toBeUndefined();
});

test("an interrupted catalogue resumes at its slice, replays concurrent removals and rejects a cursor gap", async () => {
  const { db, client, fetch } = await setup();
  await initialiseEpoch(db, "another");
  await transact(db, ["heads"], "readwrite", async (table) => {
    table("heads").put(active("kept"), "kept");
  });
  fetch
    .mockResolvedValueOnce(
      Response.json({ rows: [active("p")], after: "second", changes: "start" }),
    )
    .mockRejectedValueOnce(new TypeError("offline"));
  const update = vi.fn();
  await expect(pull(db, client, guard, newId, update)).rejects.toThrow("offline");
  expect(await keys(db, "heads")).toEqual(["kept", "p"]);
  const read = () =>
    transact(db, ["heads"], "readonly", (table) => request(table("heads").getAll()));
  expect((await read())[0].retired).not.toBe(true);
  fetch
    .mockResolvedValueOnce(Response.json({ rows: [active("q", 2)], after: null, changes: "later" }))
    .mockResolvedValueOnce(Response.json({ rows: [], after: null, changes: "later" }))
    .mockResolvedValueOnce(
      Response.json({
        rows: [{ ...active("p", 3), expiresAt: 400, generation: 2 }, active("kept", 4)],
        more: true,
        after: "more",
      }),
    )
    .mockResolvedValueOnce(
      Response.json({ rows: [{ ...active("p", 5), generation: 3 }], more: false, after: "tail" }),
    );
  await pull(db, client, guard, newId, update);
  expect(fetch.mock.calls[2]![0]).toContain("after=second");
  expect(fetch.mock.calls[4]![0]).toContain("after=start");
  expect((await read()).find((row) => row.id === "p")).toMatchObject({
    version: "v5",
    generation: 3,
    expiresAt: null,
  });
  fetch
    .mockResolvedValueOnce(Response.json({ code: "cursor" }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ rows: [active("p", 5)], after: null, changes: "new" }))
    .mockResolvedValueOnce(Response.json({ rows: [], after: null, changes: "new" }))
    .mockResolvedValueOnce(Response.json({ rows: [], after: "now", more: false }));
  await pull(db, client, guard, newId, update);
  expect((await read()).find((row) => row.id === "q")).toMatchObject({
    retired: true,
    absent: true,
  });
  expect(fetch.mock.calls.every(([url]) => /\/pages\?|\/changes\?/.test(String(url)))).toBe(true);
});

test("transient failures spread retries across a capped exponential window", () => {
  const attempts = [0, 1, 2, 3, 4, 5, 6, 100];
  const delays = (fraction: number) =>
    attempts.map((attempt) => retryDelay(attempt, () => fraction));
  expect(delays(0)).toEqual([1000, 2000, 4000, 8000, 16000, 24000, 24000, 24000]);
  expect(delays(0.5)).toEqual([1125, 2250, 4500, 9000, 18000, 27000, 27000, 27000]);
  expect(delays(1 - Number.EPSILON)).toEqual([1250, 2500, 5000, 10000, 20000, 30000, 30000, 30000]);
});
