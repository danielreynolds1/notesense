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
export function addReport(db: Store, page: string, analysis: string, at: number) {
  const rev = page + "-one",
    resource = page + "-layout",
    layout = Buffer.from("layout for " + page);
  const title = analysis === "VIB-17" ? "Bearing vibration" : "Thermal survey";
  db.prepare("INSERT INTO pages VALUES(?,?,?,?,?,?)").run(
    page,
    analysis,
    title,
    rev,
    at,
    randomUUID(),
  );
  const descriptor = {
    id: rev,
    ordinal: 1,
    layout: { id: resource, digest: digest(layout), bytes: layout.length },
    images: [],
  };
  db.prepare("INSERT INTO reports VALUES(?,?,?,?,?,?,?,?,?)").run(
    page,
    rev,
    1,
    JSON.stringify(descriptor),
    "[]",
    "[]",
    Buffer.from("source"),
    "html",
    "digest",
  );
  db.prepare("INSERT INTO resources VALUES(?,?,?,?,?)").run(
    page,
    rev,
    resource,
    layout,
    digest(layout),
  );
  changed(db, page, "", at);
}
export function seed(db: Store) {
  atomic(db, () => {
    db.exec("INSERT INTO analyses VALUES('VIB-17','start'),('THM-04','start')");
    const grant = db.prepare("INSERT INTO grants VALUES(?,?)");
    grant.run("VIB-17", dynamics);
    grant.run("VIB-17", testGroup);
    grant.run("THM-04", testGroup);
    addReport(db, "vib", "VIB-17", 1);
    addReport(db, "thermal", "THM-04", 2);
    for (const person of Object.values(staff))
      db.prepare("INSERT INTO people VALUES(?)").run(person);
    for (const [index, [layer, name, author, audience]] of [
      ["sam-circle", "Observation", "Sam", "shared"],
      ["sam-hypothesis", "Check the sensor mount", "Sam", "private"],
      ["mei-table", "Observation", "Mei", "shared"],
      ["mei-calibration", "Calibration", "Mei", "private"],
    ].entries()) {
      db.prepare(
        "INSERT INTO layers(page,id,author,label,audience,name,folded,version,created) VALUES('vib',?,?,?,?,?,?,?,?)",
      ).run(layer!, staff[author!]!, author!, audience!, name!, name!.toLowerCase(), "v1", index);
      db.prepare("INSERT INTO items VALUES('vib',?,'one','first',0,?)").run(
        layer!,
        JSON.stringify(encodeItem({ ...label, id: "one" })),
      );
    }
  });
}
export async function serviceFixture(t: TestContext, withData = true) {
  const root = temporary(t),
    history = temporary(t),
    dir = await directory();
  const db = openStore(root, tenant);
  reconcile(db, history);
  if (withData) seed(db);
  const admin = temporary(t);
  const operator = operatorFixture(admin);
  const app = repositoryServer({
    root,
    tenant,
    history,
    provider: dir.provider,
    operator: operator.options,
  });
  await app.ready();
  t.after(async () => {
    await app.close();
    db.close();
    await dir.close();
  });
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
  return { app, db, dir, root, history, signIn, client, operator };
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
