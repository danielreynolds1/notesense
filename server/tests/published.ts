import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import type {
  Commit,
  LayerEdit,
  PageView,
  Outcome,
  Audience,
} from "../../web/src/repository/protocol";
import { encodeItem, type StoredItem } from "../../web/src/storage/document";
import { label, line } from "../../web/tests/fixtures/mixed";
import { serviceFixture } from "./repository-fixture";
import { example, bearing, stage } from "./reports";
import { staff, dynamics, testGroup } from "./directory";
import { meta, one } from "../src/repo/store";

export const sam = staff.Sam + "_sam",
  mei = staff.Mei + "_mei",
  secret = staff.Sam + "_private";
export const create = (
  id: string,
  audience: Audience = "shared",
  name = "Observations",
): LayerEdit => ({ kind: "create", id, audience, name });
export const stroke = (layer: string, item = "circle") =>
  encodeItem({ ...line, id: layer + "_" + item });
export function note(layer: string, text: string, item = "box"): StoredItem {
  return {
    ...label,
    id: layer + "_" + item,
    doc: {
      type: "doc",
      content: [{ type: "paragraph", attrs: { align: "left" }, content: [{ type: "text", text }] }],
    },
  };
}
export function items(
  id: string,
  base: string,
  put: StoredItem[],
  remove: string[] = [],
): LayerEdit {
  return { kind: "items", id, base, put: put.map((item, i) => [i, item]), remove };
}
export async function published(t: TestContext) {
  const fixture = await serviceFixture(t, false);
  const {
    db,
    operator: { send, admin },
    signIn,
    client,
  } = fixture;
  const epoch = (await meta(db)).epoch;
  async function report(
    text: string,
    head: string | null = null,
    page = "vib",
    analysis = "VIB-17",
    title = "Bearing vibration",
  ) {
    const grantVersion = await one(db, "SELECT grant_version FROM analyses WHERE id=$1", analysis);
    const request = stage(
      {
        ...bearing,
        page,
        title,
        analysis,
        head,
        grantVersion: grantVersion ? String(grantVersion.grant_version) : null,
      },
      example(text),
    );
    await send(request);
    return (
      await send<{ revision: string }>({
        operation: "publish",
        epoch,
        mutation: randomUUID(),
        approval: request.approval,
      })
    ).revision;
  }
  async function grants(groups: string[], analysis = "VIB-17") {
    const expected = (await one(db, "SELECT grant_version FROM analyses WHERE id=$1", analysis))!
      .grant_version;
    return send(
      { operation: "grants", epoch, analysis, mutation: randomUUID(), expected, groups },
      admin,
    );
  }
  const first = await report("Initial");
  await grants([dynamics, testGroup]);
  const request = (edits: LayerEdit[], mutation: string = randomUUID()): Commit => ({
    format: 2,
    epoch,
    mutation,
    edits,
  });
  async function engineer(person: string) {
    const user = await signIn(person),
      read = client(user);
    const save = async (edits: LayerEdit[], status = 200, mutation?: string) => {
      const response = await read("/pages/vib/commits", request(edits, mutation), status);
      return response.json() as Outcome;
    };
    return {
      user,
      read,
      save,
      change: async (edit: LayerEdit) => (await save([edit])).versions[0]![1],
      view: async () => (await read("/pages/vib")).json() as PageView,
    };
  }
  const s = await engineer("Sam"),
    m = await engineer("Mei");
  return { ...fixture, first, s, m, report, grants, engineer, epoch, request };
}
