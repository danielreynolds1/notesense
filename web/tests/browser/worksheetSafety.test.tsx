import { expect, test, vi } from "vitest";
import { render } from "vitest-browser-react";
import { prepareContent } from "../../src/importer/prepare";
import { createPage } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import hostile from "../fixtures/untrusted.html?raw";

test("untrusted bytes cannot control the editor, read another page or initiate requests", async () => {
  const editor = await render(<Editor initialPage={createPage("p", "notes")} />);
  const control = editor.getByRole("button", { name: "Add layer" });
  const canary = "worksheet-canary";
  localStorage.setItem(canary, "intact");
  const start = performance.now();
  const read = vi.spyOn(IDBDatabase.prototype, "transaction");
  const send = vi.spyOn(window, "fetch");
  const get = vi.spyOn(Storage.prototype, "getItem");
  try {
    const { content, assets } = await prepareContent({
      name: "sample.html",
      bytes: new TextEncoder().encode(hostile),
      format: "html",
    });
    expect(assets).toEqual([]);
    expect(JSON.stringify(content.blocks)).toContain("Keep the link label");
    expect(JSON.stringify(content.blocks)).not.toMatch(
      /worksheet-canary|localStorage|url\(|Submit answers/,
    );
    expect(content.warnings.join(" ")).toMatch(/script/);
    expect(content.warnings.join(" ")).toMatch(/placeholder/);
    await new Promise(requestAnimationFrame);
    expect(read).not.toHaveBeenCalled();
    expect(get).not.toHaveBeenCalledWith(canary);
    expect(send.mock.calls.some((call) => String(call[0]).includes(canary))).toBe(false);
    expect(
      performance
        .getEntriesByType("resource")
        .filter((r) => r.startTime >= start && r.name.includes(canary)),
    ).toEqual([]);
    expect(localStorage.getItem(canary)).toBe("intact");
    await expect.element(control).toBeVisible();
    await control.click();
    await expect
      .element(editor.getByRole("button", { name: "Layer 2", exact: true }))
      .toBeVisible();
  } finally {
    read.mockRestore();
    send.mockRestore();
    get.mockRestore();
    localStorage.removeItem(canary);
  }
});
