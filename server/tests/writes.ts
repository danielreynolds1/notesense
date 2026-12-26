import { randomUUID } from "node:crypto";
import { encodeItem, type NamedPage } from "../../web/src/storage/document";
import type { Action, Patch, Publication } from "../../web/src/sync/protocol";
import { createPage } from "../../web/src/model/page";
import { illustrated } from "../../web/tests/fixtures/documentPage";
import { fixture } from "./pages";
import type { Db } from "../src/database";
import { stage } from "../src/uploads";

export function write(
  epoch: string,
  id: string,
  base: string | null,
  patch: Patch | null,
  action: Action = base ? "update" : "create",
): Publication {
  return { command: { epoch, id, action, mutation: randomUUID(), base }, patch };
}

export function white(title: string): Patch {
  return {
    formatVersion: 1,
    title,
    order: ["notes"],
    layers: [{ id: "notes", info: { name: "Notes", visible: true, locked: false }, order: [] }],
  };
}

export function lesson(text: string, id = "one") {
  const first = illustrated(id);
  const source = {
    ...first.source,
    bytes: new TextEncoder().encode(
      '<img alt="Bearing velocity in mm/s over 100 s, peaking at 60 s" src="data:image/png;base64,' +
        Buffer.from(first.assets[0]!.bytes).toString("base64") +
        '"><p>' +
        text +
        "</p>",
    ),
  };
  const drawings = first.layout.drawings.map((d) => (d.kind === "run" ? { ...d, text } : d));
  return { ...first, source, layout: { ...first.layout, drawings } };
}

export async function create(
  db: Db,
  epoch: string,
  named: NamedPage = { page: createPage("page", "notes", lesson("Dolphin")), title: "Marine" },
  time = 1,
) {
  const { manifest, objects } = await fixture(named);
  for (const { upload, bytes } of objects) stage(db, upload, 0, bytes, time);
  const patch: Patch = {
    formatVersion: manifest.formatVersion,
    title: named.title,
    order: named.page.layers.map((l) => l.id),
    layers: named.page.layers.map(({ id, items, ...info }) => ({
      id,
      info,
      put: items.map(encodeItem),
      order: items.map((i) => i.id),
    })),
    append: [...manifest.page.background],
  };
  return write(epoch, named.page.id, null, patch);
}
