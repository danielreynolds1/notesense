import { randomUUID } from "node:crypto";
import type { DocumentRevision } from "../../../web/src/model/background";
import { validateRevision } from "../../../web/src/storage/background";
import { fields, collection } from "../../../web/src/storage/validation";
import { formatOf } from "../../../web/src/importer/client";
import type { FileRef, Revision } from "../../../web/src/repository/protocol";
import { extract } from "../extract";
import { type Store, digest, one } from "./store";
import { check, id, name, validate } from "./contract";
import { type Operator, authorised, audit } from "./operators";
import { changed, commit } from "./journal";
import { reportText } from "./projection";

export type Target = {
  analysis: string;
  page: string;
  title: string;
  head: string | null;
  grantVersion: string | null;
};
export type Approval = { epoch: string; mutation: string; approval: string };
export type Staged = {
  target: Target;
  revision: DocumentRevision;
  blocks: string[];
  expires: number;
};
export function pack(report: DocumentRevision) {
  const encode = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
  return {
    ...report,
    source: { ...report.source, bytes: encode(report.source.bytes) },
    assets: report.assets.map((a) => ({ ...a, bytes: encode(a.bytes) })),
  };
}
export function approvalFor(target: Target, report: unknown) {
  return digest(JSON.stringify([target, report]));
}
function bytes(value: unknown) {
  check(typeof value === "string");
  const decoded = Buffer.from(value, "base64");
  check(decoded.toString("base64") === value);
  return decoded;
}
function unpack(value: unknown) {
  const input = fields(value, ["id", "layout", "warnings", "source", "assets"]);
  const source = fields(input.source, ["name", "bytes", "format"]);
  const assets = collection(input.assets).map((image) => {
    const asset = fields(image, ["id", "bytes", "width", "height"]);
    check(id(asset.id) !== "layout");
    return { ...asset, bytes: bytes(asset.bytes) };
  });
  const revision = { ...input, source: { ...source, bytes: bytes(source.bytes) }, assets };
  validateRevision(revision);
  check(revision.source.format === formatOf(revision.source.name));
  id(revision.id);
  check(!revision.layout.drawings.some((d) => d.kind === "image" && d.asset === null));
  return revision;
}
export function targetFor(value: unknown): Target {
  const raw = fields(value, ["analysis", "page", "head", "title", "grantVersion"]);
  return {
    analysis: id(raw.analysis),
    page: id(raw.page),
    title: name(raw.title),
    head: raw.head === null ? null : id(raw.head),
    grantVersion: raw.grantVersion === null ? null : id(raw.grantVersion),
  };
}
export async function prepare(
  target: Target,
  report: unknown,
  approval: string,
  ttl: number,
): Promise<Staged> {
  check(approvalFor(target, report) === approval);
  const revision = validate(() => unpack(report));
  const blocks = await extract(revision);
  return { target, revision, blocks, expires: Date.now() + ttl };
}
function ref(id: string, bytes: Uint8Array): FileRef {
  return { id, digest: digest(bytes), bytes: bytes.length };
}
export function resources(r: DocumentRevision, ordinal: number) {
  const layout = Buffer.from(JSON.stringify(r.layout));
  const descriptor: Revision = {
    id: r.id,
    ordinal,
    layout: ref("layout", layout),
    images: r.assets.map((a) => ({ ...ref(a.id, a.bytes), width: a.width, height: a.height })),
  };
  return { layout, descriptor };
}
export async function install(db: Store, who: Operator, staged: Staged) {
  const {
    target: { analysis, page, title, head, grantVersion },
    revision: r,
    blocks,
  } = staged;
  const existing = await one(
    db,
    "SELECT grant_version FROM analyses WHERE id=$1 FOR UPDATE",
    analysis,
  );
  check((existing?.grant_version ?? null) === grantVersion, "stale");
  if (!existing) await db.query("INSERT INTO analyses VALUES($1,$2)", [analysis, randomUUID()]);
  const previous = await one(
    db,
    `SELECT p.analysis,p.latest,r.ordinal FROM pages p JOIN reports r ON p.id=r.page AND p.latest=r.id WHERE p.id=$1`,
    page,
  );
  check(
    previous ? previous.analysis === analysis && previous.latest === head : head === null,
    "stale",
  );
  check(!(await one(db, "SELECT 1 FROM reports WHERE page=$1 AND id=$2", page, r.id)), "stale");
  const ordinal = (previous?.ordinal ?? 0) + 1;
  const { layout, descriptor } = resources(r, ordinal);
  if (!previous)
    await db.query("INSERT INTO pages VALUES($1,$2,$3,$4,0,'')", [page, analysis, title, r.id]);
  else await db.query("UPDATE pages SET latest=$1,title=$2 WHERE id=$3", [r.id, title, page]);
  await db.query("INSERT INTO reports VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)", [
    page,
    r.id,
    ordinal,
    descriptor,
    JSON.stringify(blocks),
    JSON.stringify(r.layout.regions),
    r.source.bytes,
    r.source.format,
    digest(r.source.bytes),
  ]);
  const save = (key: string, data: Uint8Array, hash: string) =>
    db.query("INSERT INTO resources VALUES($1,$2,$3,$4,$5)", [page, r.id, key, data, hash]);
  await save("layout", layout, descriptor.layout.digest);
  for (const [i, image] of r.assets.entries())
    await save(image.id, image.bytes, descriptor.images[i]!.digest);
  await reportText(db, page, title, r.id, blocks);
  await changed(db, page, "", Date.now());
  await audit(db, who, previous ? "correct" : "publish", analysis, page);
  return { analysis, page, revision: r.id, ordinal };
}
export function publish(
  db: Store,
  history: string,
  who: Operator,
  confirmation: Approval,
  staged: Staged | undefined,
) {
  const { epoch, mutation, approval } = confirmation;
  const key = { actor: who.actor, epoch, mutation, request: { operation: "publish", approval } };
  return commit(
    db,
    history,
    key,
    () => authorised(db, who, "publish"),
    () => {
      check(staged && staged.expires > Date.now(), "missing");
      check(approvalFor(staged.target, pack(staged.revision)) === approval);
      return install(db, who, staged);
    },
  );
}
