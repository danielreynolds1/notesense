import { mkdtemp } from "node:fs/promises";
import { join } from "node:path";
import { certificate, connection, job } from "./service.mjs";
import { isolated } from "./databases.mjs";

export const target = (app, database = app.database) => {
  const url = new URL(database);
  return {
    ...app.env,
    NOTESENSE_MAINTENANCE_TARGET: url.hostname + url.pathname,
    NOTESENSE_DATABASE: connection(database),
  };
};

// Test-only consistent, offline physical copy. PostgreSQL refuses to clone
// a database while any server is using it. The cluster drill uses base backup + WAL.
export async function snapshot(app) {
  const { position } = await job(app.env, "checkpoint");
  await app.stop();
  const copy = await isolated(app.database);
  app.after(copy.drop);
  await app.start();
  return { ...copy, position };
}

export async function rehearsal(app, copy) {
  const { position, digest } = await job(app.env, "checkpoint");
  const trust = {
    NOTESENSE_TRUST_POSITION: String(position),
    NOTESENSE_TRUST_DIGEST: digest || "-",
  };
  const env = { ...target(app, copy.database), ...trust };
  const verified = await job(env, "restore");
  const keys = () => mkdtemp(join(app.root, "keys-")).then(certificate);
  const preview = {
    ...env,
    NOTESENSE_VERIFY_ONLY: "1",
    NOTESENSE_PROTECTION_PEM: await keys(),
  };
  const approve = {
    ...env,
    NOTESENSE_NEXT_EPOCH: verified.nextEpoch,
    NOTESENSE_APPROVED_SEAL: verified.seal,
  };
  const activate = async () => {
    const { seal } = await job(
      { ...target(app), ...trust, NOTESENSE_APPROVED_SEAL: verified.seal },
      "fence",
    );
    if (seal !== verified.seal) throw new Error("Mismatched canonical state");
    const { epoch } = await job(approve, "activate");
    return { ...env, NOTESENSE_EPOCH: epoch, NOTESENSE_PROTECTION_PEM: await keys() };
  };
  return { verified, preview, env, approve, activate };
}
