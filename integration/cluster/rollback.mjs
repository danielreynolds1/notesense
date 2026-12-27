import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { kube, pods, readState, sql, testApp, until } from "./client.mjs";
import { reviewer, items, note } from "../review.mjs";
import { pipeline } from "../pipeline.mjs";
import { verifyCases } from "../workload.mjs";

assert.equal(process.env.DRILL_NAMESPACE, "notesense-rehearsal");
const start = performance.now();
const { page, id, save, position } = readState("after");
const app = testApp();
const original = pods();
assert.equal(original.length, 2);
const deploy = "deployment/notesense-api";
const current = () => JSON.parse(kube("get", deploy, "-o", "json"));
const revision = current().metadata.annotations["deployment.kubernetes.io/revision"];
const template = current().spec.template;
const api = template.spec.containers.find((c) => c.name === "api");
assert.ok(api.image.startsWith("notesense-api:"));
assert.ok(!api.env.some((row) => row.name === "NOTESENSE_VERIFY_ONLY"));
const user = await reviewer(app, "Mei", page);
const epoch = user.session.epoch;
assert.notEqual(epoch, save.epoch);
const layer = (await user.view()).layers[0];
const fresh = user.request([
  items(layer.id, layer.version, [[2, note(layer.id, "Review after cutover", "activated")]]),
]);
const saved = await user.commit(fresh, 200, testApp(original[0]).url);
assert.equal(
  sql("SELECT confirmed FROM repository WHERE confirmed=position"),
  String(position + 1),
);

// Introduce an incompatible deployment configuration. Only the surge pod
// sees it. Revert the pod template to the compatible, activated .NET deployment.
kube("set", "env", deploy, "-c", "api", "NOTESENSE_LINEAGE=" + randomUUID());
try {
  const broken = await until(() => {
    const next = JSON.parse(
      kube("get", "pods", "-l", "app=notesense-api", "-o", "json"),
    ).items.find((p) => !original.includes(p.metadata.name) && p.status.phase === "Running");
    return next?.metadata.name;
  }, "new revision");
  await until(
    () => kube("logs", broken, "-c", "api").includes("Repository not ready"),
    "rejected generation",
  );
  assert.deepEqual(pods(), original);
  assert.equal(current().status.availableReplicas, 2);
  assert.deepEqual(await user.commit(fresh, 200, testApp(original[1]).url), saved);
  assert.equal((await user.find("Review after cutover")).rows[0].id, page);
} finally {
  kube("rollout", "undo", deploy, "--to-revision=" + revision);
  kube("rollout", "status", deploy, "--timeout=120s");
}
assert.deepEqual(current().spec.template, template);
assert.equal(pods().length, 2);
for (const pod of pods()) {
  const target = testApp(pod);
  assert.equal((await pipeline(target, id, page).context()).epoch, epoch);
  assert.deepEqual(await user.commit(fresh, 200, target.url), saved);
  assert.deepEqual(
    (await user.find("Review after cutover", undefined, 200, target.url)).rows.map((r) => r.id),
    [page],
  );
}
assert.equal(
  sql("SELECT confirmed FROM repository WHERE confirmed=position"),
  String(position + 1),
);
assert.equal(sql("SELECT count(*) FROM receipts WHERE mutation='" + fresh.mutation + "'"), "1");
const removed = await reviewer(app, "Sam", page);
assert.deepEqual(await removed.call(removed.path, undefined, 404), { code: "missing" });
await verifyCases(app, true);
console.log(
  JSON.stringify({
    ms: performance.now() - start,
    ready: 2,
    activatedEpochPreserved: true,
    postRestoreWrite: true,
    oneReceipt: true,
    position: position + 1,
  }),
);
