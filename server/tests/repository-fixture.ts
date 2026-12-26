import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { sendOperator, type Credentials } from "../src/repo/socket";
import assert from "node:assert/strict";
import type { TestContext } from "node:test";
import { randomUUID } from "node:crypto";
import { api, type Session } from "../../web/src/repository/protocol";
import { encodeItem } from "../../web/src/storage/document";
import { label } from "../../web/tests/fixtures/mixed";
import { atomic, digest, openStore, type Store } from "../src/repo/store";
import { repositoryServer } from "../src/repo/server";
import { changed, reconcile } from "../src/repo/journal";
import type { Viewer } from "../src/repo/access";
import { directory, dynamics, login, staff, tenant, testGroup } from "./directory";
import { isolated } from "./databases";
import { temporary } from "./helpers";

export const expected = {
  Sam: { pages: ["vib"], layers: ["sam-circle", "sam-hypothesis", "mei-table"] },
  Mei: { pages: ["thermal", "vib"], layers: ["sam-circle", "mei-table", "mei-calibration"] },
  Both: { pages: ["thermal", "vib"], layers: ["sam-circle", "mei-table"] },
  Jo: { pages: [], layers: [] },
};
export const memberships = {
  Sam: [dynamics],
  Mei: [testGroup],
  Both: [dynamics, testGroup],
  Jo: [],
};
export function reader(person: keyof typeof expected): Viewer {
  return {
    author: { id: staff[person]!, name: person },
    tenant,
    context: "ctx-" + person,
    cursorKey: "fixture",
    groups: memberships[person],
    revoked: new Int32Array(new SharedArrayBuffer(4)),
    validUntil: Date.now() + 3600_000,
  };
}
export async function addReport(db: Store, page: string, analysis: string, at: number) {
  const revision = page + "-one",
    id = page + "-layout",
    bytes = Buffer.from("layout for " + page);
  const title = analysis === "VIB-17" ? "Bearing vibration" : "Thermal survey";
  await db.query("INSERT INTO pages VALUES($1,$2,$3,$4,$5,$6)", [
    page,
    analysis,
    title,
    revision,
    at,
    randomUUID(),
  ]);
  const descriptor = {
    id: revision,
    ordinal: 1,
    layout: { id, digest: digest(bytes), bytes: bytes.length },
    images: [],
  };
  await db.query("INSERT INTO reports VALUES($1,$2,1,$3,'[]','[]',$4,'html','digest')", [
    page,
    revision,
    descriptor,
    Buffer.from("source"),
  ]);
  await db.query("INSERT INTO resources VALUES($1,$2,$3,$4,$5)", [
    page,
    revision,
    id,
    bytes,
    digest(bytes),
  ]);
  await changed(db, page, "", at);
}
export async function seed(db: Store) {
  await atomic(db, async () => {
    await db.query("INSERT INTO analyses VALUES('VIB-17','start'),('THM-04','start')");
    await db.query("INSERT INTO grants VALUES('VIB-17',$1),('VIB-17',$2),('THM-04',$2)", [
      dynamics,
      testGroup,
    ]);
    await addReport(db, "vib", "VIB-17", 1);
    await addReport(db, "thermal", "THM-04", 2);
    for (const person of Object.values(staff))
      await db.query("INSERT INTO people VALUES($1)", [person]);
    for (const [index, [layer, name, author, audience]] of (
      [
        ["sam-circle", "Observation", "Sam", "shared"],
        ["sam-hypothesis", "Check the sensor mount", "Sam", "private"],
        ["mei-table", "Observation", "Mei", "shared"],
        ["mei-calibration", "Calibration", "Mei", "private"],
      ] as const
    ).entries()) {
      await db.query(
        "INSERT INTO layers(page,id,author,label,audience,name,folded,version,created) VALUES('vib',$1,$2,$3,$4,$5,$6,'v1',$7)",
        [layer, staff[author], author, audience, name, name.toLowerCase(), index],
      );
      await db.query("INSERT INTO items VALUES('vib',$1,'one','first',0,$2)", [
        layer,
        encodeItem({ ...label, id: "one" }),
      ]);
    }
  });
}
export async function serviceFixture(t: TestContext, withData = true) {
  const { database, drop } = await isolated();
  const history = temporary(t),
    dir = await directory();
  const db = await openStore(database, tenant);
  const operator = operatorFixture(temporary(t));
  let app: Awaited<ReturnType<typeof repositoryServer>>;
  t.after(async () => {
    await app?.close();
    await db.end();
    await dir.close();
    await drop();
  });
  await reconcile(db, history);
  if (withData) await seed(db);
  app = await repositoryServer({
    database,
    tenant,
    history,
    provider: dir.provider,
    operator: operator.options,
  });
  await app.ready();
  const signIn = async (person: string) => {
    dir.config.person = person;
    return login(app);
  };
  function client(who: {
    cookies: Record<string, string>;
    headers: Record<string, string>;
    session: Session;
  }) {
    return async (path: string, payload?: object, expectedStatus = 200) => {
      const r = await app.inject({
        method: payload ? "POST" : "GET",
        url: api + path,
        cookies: who.cookies,
        headers: who.headers,
        ...(payload && { payload }),
      });
      assert.equal(r.statusCode, expectedStatus, r.body.slice(0, 160));
      assert.equal(r.headers["cache-control"], "private, no-store");
      return r;
    };
  }
  return { app, db, dir, database, history, signIn, client, operator };
}

export function operatorFixture(root: string) {
  const options = { socket: join(root, "ops"), allowlist: join(root, "roles.json") };
  const publisher = { tenant, id: "publisher", key: randomUUID() },
    admin = { tenant, id: "admin", key: randomUUID() },
    second = { tenant, id: "second", key: randomUUID() };
  writeFileSync(
    options.allowlist,
    JSON.stringify({
      tenant,
      operators: [publisher, admin, second].map(({ id, key }) => ({
        id,
        sha256: digest(key),
        grants: id !== "publisher",
        publish: id === "publisher",
      })),
    }),
    { mode: 0o600 },
  );
  const send = <T = unknown>(command: object, credentials: Credentials = publisher) =>
    sendOperator<T>(options.socket, credentials, command);
  return { options, publisher, admin, second, send };
}
