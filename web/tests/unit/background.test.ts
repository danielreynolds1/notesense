import { expect, test } from "vitest";
import { selectedRevision } from "../../src/model/background";
import { appendRevision, createPage, setLayerLocked } from "../../src/model/page";
import { cell, revision } from "../fixtures/background";

test("editions append once in acceptance order, independent of the view", () => {
  const r1 = revision("one", [cell(100, 100, 200)]);
  const r2 = revision("two");
  const r3 = revision("three");
  const blank = createPage("white", "notes");
  expect(blank.background).toEqual({ kind: "white" });
  expect(appendRevision(blank, r1)).toBe(blank);
  const page = createPage("p", "l", r1);
  expect(page.layers).toMatchObject([{ id: "l", locked: false, visible: true, items: [] }]);
  const before = setLayerLocked(appendRevision(page, r2), "l", true);
  expect(selectedRevision(before.background, "one")).toBe(r1);
  const after = appendRevision(before, r3);
  expect(after.background).toEqual({ kind: "document", revisions: [r1, r2, r3] });
  expect(selectedRevision(after.background, "obsolete")).toBe(r3);
  expect(after.layers).toBe(before.layers);
  expect(after.id).toBe(page.id);
  expect(appendRevision(after, revision("one"))).toBe(after);
  expect(selectedRevision(before.background)).toBe(r2);
  expect(selectedRevision(page.background)).toBe(r1);
});
