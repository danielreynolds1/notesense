import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as wait } from "node:timers/promises";
import { meta, one, rows } from "../src/repo/store";
import { approvalFor } from "../src/repo/reports";
import { openSocket, sendOperator } from "../src/repo/socket";
import { RepositoryPool } from "../src/repo/pool";
import { dynamics, tenant } from "./directory";
import { serviceFixture, operatorFixture } from "./repository-fixture";
import { temporary } from "./helpers";
import { bearing, example, stage } from "./reports";

test("staging, cancellation, wrong source or image, swapped bytes and lost acknowledgement", async (t) => {
  const {
    operator: { send, admin },
    db,
    client,
    signIn,
  } = await serviceFixture(t, false);
  const reader = client(await signIn("Sam"));
  const epoch = (await meta(db)).epoch;
  const request = stage(bearing, example("Dolphin", "r1"));
  const confirm = {
    operation: "publish",
    approval: request.approval,
    epoch,
    mutation: randomUUID(),
  };
  await assert.rejects(send(request, admin), { code: "forbidden" });
  const invalid = structuredClone(request);
  invalid.report.assets[0]!.bytes = "aGVsbG8=";
  await assert.rejects(send(invalid), { code: "invalid" });
  invalid.approval = approvalFor(bearing, invalid.report);
  await assert.rejects(send(invalid), { code: "invalid" });
  const wrong = structuredClone(request);
  wrong.report.source.bytes = Buffer.from("<p>Wrong</p>").toString("base64");
  wrong.approval = approvalFor(bearing, wrong.report);
  await assert.rejects(send(wrong), { code: "invalid" });
  await send(request);
  await reader("/pages/vib", undefined, 404);
  await reader("/pages/vib/revisions/r1/resources/chart", undefined, 404);
  await send({ ...confirm, operation: "cancel" });
  await assert.rejects(send(confirm), { code: "missing" });
  for (const table of ["pages", "reports", "resources", "events", "fragments", "audit"])
    assert(!(await one(db, "SELECT 1 FROM " + table)));
  await send(request);
  const receipt = await send(confirm);
  assert.deepEqual(await send(confirm), receipt);
  assert.equal((await one(db, "SELECT count(*)::int AS n FROM reports"))!.n, 1);
  assert.equal((await one(db, "SELECT count(*)::int AS n FROM grants"))!.n, 0);
  await reader("/pages/vib", undefined, 404);
  await assert.rejects(send({ ...confirm, approval: "different" }), { code: "replay" });
});
test("publications require current approval, retain earlier resources and keep source private", async (t) => {
  const {
    operator: { send, admin },
    db,
    client,
    signIn,
  } = await serviceFixture(t, false);
  const epoch = (await meta(db)).epoch;
  async function prepare(text: string, head: string | null, grantVersion: string | null) {
    const request = stage({ ...bearing, head, grantVersion }, example(text, text));
    await send(request);
    return { operation: "publish", approval: request.approval, epoch, mutation: randomUUID() };
  }
  await send(await prepare("First", null, null));
  const inspected = await send<{ expected: string }>({ operation: "inspect", analysis: "VIB-17" });
  const interrupted = await prepare("Interrupted", "First", inspected.expected);
  const { version } = await send<{ version: string }>(
    {
      operation: "grants",
      analysis: "VIB-17",
      groups: [dynamics],
      epoch,
      expected: inspected.expected,
      mutation: "allow",
    },
    admin,
  );
  await assert.rejects(send(interrupted), { code: "stale" });
  const a = await prepare("Second", "First", version),
    b = await prepare("Other", "First", version);
  await send(a);
  await assert.rejects(send(b), { code: "stale" });
  const read = client(await signIn("Sam"));
  const page = (await read("/pages/vib")).json();
  assert.equal(page.latest, "Second");
  assert.deepEqual(
    page.revisions.map((r: { id: string }) => r.id),
    ["First", "Second"],
  );
  assert(!JSON.stringify(page).includes("source"));
  for (const id of ["First", "Second"]) {
    const base = "/pages/vib/revisions/" + id + "/resources/";
    const layout = (await read(base + "layout")).json();
    assert.equal(layout.drawings[1].text, id);
    assert(!JSON.stringify(layout).includes("discarded"));
    assert.deepEqual(
      (await read(base + "chart")).rawPayload,
      Buffer.from(example().assets[0]!.bytes),
    );
    await read(base + "source", undefined, 404);
  }
  assert.deepEqual(
    (await rows(db, "SELECT display FROM fragments WHERE field='report'")).map((r) => r.display),
    ["Second"],
  );
});
test("idle staging expires without a journal or visible record", async (t) => {
  const { database, history, db } = await serviceFixture(t, false);
  const pool = await RepositoryPool.start({ database, history, tenant }),
    op = operatorFixture(temporary(t));
  const local = await openSocket(pool, op.options, 15);
  try {
    const req = stage(bearing, example());
    await sendOperator(op.options.socket, op.publisher, req);
    await wait(40);
    await assert.rejects(
      op.send({
        operation: "publish",
        epoch: pool.epoch,
        approval: req.approval,
        mutation: "idle",
      }),
      { code: "missing" },
    );
    assert.equal((await meta(db)).position, 0);
  } finally {
    await local.close();
    await pool.close();
  }
});
