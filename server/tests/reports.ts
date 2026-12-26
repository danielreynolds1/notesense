import { randomUUID } from "node:crypto";
import { illustrated } from "../../web/tests/fixtures/documentPage";
import { approvalFor, pack, type Target } from "../src/repo/reports";
import type { DocumentRevision } from "../../web/src/model/background";

export function example(text = "Dolphin", id: string = randomUUID()): DocumentRevision {
  const original = illustrated(id);
  const bytes = new TextEncoder().encode(
    '<script>discarded</script><img alt="Bearing velocity in mm/s over 100 s, peaking at 60 s" src="data:image/png;base64,' +
      Buffer.from(original.assets[0]!.bytes).toString("base64") +
      '"><p>' +
      text +
      "</p>",
  );
  const drawings = original.layout.drawings.map((d) => (d.kind === "run" ? { ...d, text } : d));
  return {
    ...original,
    source: { ...original.source, bytes },
    layout: { ...original.layout, drawings },
  };
}
export const bearing: Target = {
  analysis: "VIB-17",
  page: "vib",
  title: "Bearing vibration",
  head: null,
  grantVersion: null,
};
export function stage(target: Target, revision: DocumentRevision) {
  const report = pack(revision);
  return { operation: "stage", target, report, approval: approvalFor(target, report) };
}
