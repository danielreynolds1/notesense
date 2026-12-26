import { expect, test, vi } from "vitest";
import { holdRights } from "../../src/library/rights";
import { StalePage } from "../../src/storage/catalogue";
import { request } from "../../src/storage/database";
import { readCopy, readPage, savePage } from "../../src/storage/pages";
import { preference, remember } from "../../src/storage/preferences";
import { claimPage, renewalMs } from "../../src/storage/writers";
import { mixedPage } from "../fixtures/mixed";
import { testDatabase } from "./database";

const place = { selectedLayerId: "findings", centre: { x: 4, y: 5 }, zoom: 1.25 };

test("rights renew every ten seconds and remain with inactive pages until they are safe", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const renew = vi.fn(async () => true);
  const release = vi.fn(async () => {});
  const lost = vi.fn();
  const rights = holdRights({ token: "token", current: () => true, renew, release }, lost);
  try {
    await rights.releaseIfIdle(true, false);
    await rights.releaseIfIdle(false, true);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(renew).toHaveBeenCalledTimes(3);
    expect(release).not.toHaveBeenCalled();
    await rights.releaseIfIdle(false, false);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(renew).toHaveBeenCalledTimes(3);
    expect(release).toHaveBeenCalledOnce();
    expect(lost).not.toHaveBeenCalled();
  } finally {
    await rights.release();
    vi.useRealTimers();
  }
});

test("lease renewal, method changes and expiry protect the latest writer from stale releases", async () => {
  const db = await testDatabase();
  let time = 100;
  const now = () => time;
  const claim = (token: string, locks: LockManager | null = null) =>
    claimPage(db, "a", token, now, locks);
  const a = (await claim("a")).owner!;
  expect(a.current()).toBe(true);
  time += renewalMs;
  expect(await a.renew()).toBe(true);
  time += 29_999;
  expect((await claim("b")).owner).toBeNull();
  expect((await claim("c", navigator.locks)).owner).toBeNull();
  time++;
  expect(a.current()).toBe(false);
  const c = (await claim("c", navigator.locks)).owner!;
  expect(await a.renew()).toBe(false);
  await a.release();
  expect((await claim("d")).owner).toBeNull();
  expect((await claim("e", navigator.locks)).owner).toBeNull();
  expect(await c.renew()).toBe(true);
  time += 30_000;
  const d = (await claim("d")).owner!;
  expect(await c.renew()).toBe(false);
  await c.release();
  expect(await d.renew()).toBe(true);
  await d.release();
});

test("an expired or denied owner cannot change either saved version or the last remembered view", async () => {
  const db = await testDatabase();
  const page = mixedPage();
  const { id } = page;
  let time = 0;
  const now = () => time;
  const a = (await claimPage(db, id, "a", now, null)).owner!;
  const save = { page, title: "A", base: null, writeId: "1", editedAt: 1, token: "a" };
  const base = await savePage(db, save, now);
  await remember(db, id, "a", 1, place, now);
  await remember(db, id, "a", 1, "last", now);
  expect((await claimPage(db, id, "busy", now, null)).owner).toBeNull();
  time += 30_000;
  await expect(savePage(db, { ...save, base, writeId: "old" }, now)).rejects.toThrow(StalePage);
  const b = (await claimPage(db, id, "b", now, null)).owner!;
  const updated = await savePage(db, { ...save, base, token: "b", title: "B", writeId: "2" }, now);
  for (const token of ["busy", "a"]) {
    await expect(
      savePage(db, { ...save, base: updated, token, writeId: "3" }, now),
    ).rejects.toThrow(StalePage);
    await expect(remember(db, id, token, 1, { ...place, zoom: 3 }, now)).rejects.toThrow(StalePage);
  }
  expect(await a.renew()).toBe(false);
  expect(await preference(db, id)).toEqual(place);
  expect(await preference(db)).toBe(id);
  expect((await readPage(db, id)).entry).toEqual(updated.entry);
  expect((await readPage(db, id, "previous")).title).toBe("A");
  await b.release();
});

test("Edit a copy reads the latest save including hidden layers and writes separate records", async () => {
  const db = await testDatabase();
  const page = mixedPage();
  const { id } = page;
  const source = (await claimPage(db, id, "a")).owner!;
  const save = { page, title: "A", base: null, writeId: "1", editedAt: 1, token: "a" };
  const base = await savePage(db, save);
  expect((await claimPage(db, id, "reader")).owner).toBeNull();
  await savePage(db, { ...save, base, title: "Latest", writeId: "2" });
  const copy = await readCopy(db, id, "copy");
  expect(copy).toEqual({ page: { ...page, id: "copy" }, title: "Latest (copy)" });
  const dest = (await claimPage(db, "copy", "b")).owner!;
  const saved = await savePage(db, { ...save, ...copy, token: "b", writeId: "3" });
  expect(saved.entry.previous).toBeNull();
  expect(await request(db.transaction("items").objectStore("items").count())).toBe(8);
  await savePage(db, {
    ...save,
    ...copy,
    base: saved,
    title: "Edited copy",
    token: "b",
    writeId: "4",
  });
  expect((await readPage(db, id)).title).toBe("Latest");
  await Promise.all([source.release(), dest.release()]);
});
