import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { TestContext } from "node:test";

export function temporary(t: TestContext) {
  const root = mkdtempSync(join(tmpdir(), "notesense-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  return root;
}
