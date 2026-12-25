import { TextSelection } from "prosemirror-state";
import { expect, onTestFinished, test, vi } from "vitest";
import { userEvent } from "vitest/browser";
import type { TextBox } from "../../src/model/text";
import { cleanClipboard } from "../../src/ui/text/clipboard";
import {
  bold,
  formatting,
  italic,
  setAlignment,
  setHeading,
  setStyle,
  toggleList,
  underline,
} from "../../src/ui/text/commands";
import { createTextEditor } from "../../src/ui/text/createTextEditor";
import { readDocument } from "../../src/ui/text/schema";

function edit(original: TextBox | null = null) {
  const host = document.createElement("div");
  host.style.width = "240px";
  document.body.append(host);
  const editor = createTextEditor(host, {
    original,
    itemId: "test",
    position: { x: 10, y: 20 },
    width: 240,
    onChange: vi.fn(),
    onFinish: vi.fn(),
  });
  onTestFinished(() => {
    editor.destroy();
    host.remove();
  });
  return editor;
}

test("paste preserves editable supported blocks and runs while stripping markup, data and media", async () => {
  const editor = edit();
  const html = `<h2 style="text-align:center" onclick="alert()">Summary</h2>
  <ol start="3"><li><a href="https://example.org"><strong><span style="color:#6446d6;font-size:18pt;position:fixed">First</span></strong></a></li>
  <li><span style="font-size:2000px;background:black"><em>Second</em><u>!</u></span></li></ol>
  <img src="x" onerror="alert()"><script>bad()</script><iframe src="x"></iframe><object data="x"></object>`;
  expect(cleanClipboard(html)).not.toMatch(
    /onclick|onerror|position|href|script|img|iframe|object|background/,
  );
  expect(editor.view.pasteHTML(html)).toBe(true);
  const element = editor.view.dom;
  expect(element.querySelector("h2")?.style.textAlign).toBe("center");
  expect(element.querySelector("ol")?.start).toBe(3);
  expect(element.querySelector("li strong")?.textContent).toBe("First");
  expect(element.querySelector<HTMLElement>("strong span")?.style.fontSize).toBe("24px");
  expect(element.querySelector("li em")?.textContent).toBe("Second");
  expect(element.querySelector("li u")?.textContent).toBe("!");
  expect(element.querySelector("a,img,script,iframe,object")).toBeNull();
  await userEvent.keyboard("{End} edit");
  const box = editor.finish();
  expect(box).toBeTruthy();
  const json = JSON.stringify(box);
  expect(json).not.toMatch(/example.org|alert|position|background|bad\(|2000px|iframe/);
  expect(json).toContain("#6446d6");
  expect(readDocument(box?.doc).textContent).toBe("SummaryFirstSecond! edit");
  const reopened = edit(box);
  expect(reopened.view.dom.querySelectorAll("ol li")).toHaveLength(2);
  expect(reopened.finish()).toBe(box);
});

test("pasted div paragraphs retain alignment and concrete colours without flattening a wrapper", () => {
  const editor = edit();
  editor.view.pasteHTML(
    '<div><div style="text-align:right"><span style="color:red">Red</span></div>' +
      '<div align="center"><span style="color:rebeccapurple">Purple</span></div>' +
      '<p style="color:currentColor">Default</p><ul><li>List</li></ul></div>',
  );
  const { dom } = editor.view;
  const paragraphs = Array.from(dom.querySelectorAll<HTMLParagraphElement>(":scope > p"));
  expect(paragraphs.map((p) => p.textContent)).toEqual(["Red", "Purple", "Default"]);
  expect(paragraphs.map((p) => p.style.textAlign)).toEqual(["right", "center", "left"]);
  expect(dom.querySelector("ul > li")?.textContent).toBe("List");
  const saved = JSON.stringify(editor.finish()?.doc);
  expect(saved).toContain("#ff0000");
  expect(saved).toContain("#663399");
  expect(saved.match(/"type":"colour"/g)).toHaveLength(2);
});

test("plain paste keeps consecutive and trailing breaks in the destination's style", () => {
  const editor = edit();
  editor.run(bold);
  editor.pastePlain("Heading\r\nFirst\n\nLast\n");
  const node = editor.view.dom;
  expect(node.querySelector("h1,ol,em")).toBeNull();
  expect(node.textContent).toBe("HeadingFirstLast");
  expect(node.querySelector("p")?.textContent).toBe("HeadingFirstLast");
  expect(node.querySelectorAll("strong")).toHaveLength(3);
  const doc = editor.finish()?.doc;
  expect(JSON.stringify(doc).match(/hard_break/g)).toHaveLength(4);
  expect(readDocument(doc).textContent).toBe("HeadingFirstLast");
});

test("Select All reports the first run and changing block style keeps each alignment", async () => {
  const editor = edit();
  const { view } = editor;
  await userEvent.keyboard("Title{Enter}Second");
  editor.run(setAlignment("right"));
  await userEvent.keyboard("{Control>}{Home}{/Control}");
  editor.run(setAlignment("center"));
  await userEvent.keyboard("{Control>}a{/Control}");
  editor.run(setStyle({ size: 32 }));
  editor.run(setStyle({ colour: "#c223af" }));
  editor.run(setHeading(2));
  expect(formatting(view.state)).toMatchObject({
    heading: 2,
    align: "center",
    size: 32,
    colour: "#c223af",
  });
  const alignments = (tag: string) =>
    Array.from(view.dom.querySelectorAll<HTMLElement>(tag), (element) => element.style.textAlign);
  expect(alignments("h2")).toEqual(["center", "right"]);
  editor.run(setHeading(0));
  expect(alignments("p")).toEqual(["center", "right"]);
});

test("a whole-box selection can switch list styles and return to paragraphs", async () => {
  const editor = edit();
  const { view } = editor;
  await userEvent.keyboard("Alpha{Enter}Beta{Control>}a{/Control}");
  editor.run(toggleList("bullet_list"));
  expect(formatting(view.state).list).toBe("bullet_list");
  await userEvent.keyboard("{Control>}a{/Control}");
  editor.run(toggleList("ordered_list"));
  expect(formatting(view.state).list).toBe("ordered_list");
  expect(view.dom.querySelectorAll("ol > li")).toHaveLength(2);
  await userEvent.keyboard("{Control>}a{/Control}");
  editor.run(toggleList("ordered_list"));
  expect(view.dom.querySelectorAll(":scope > p")).toHaveLength(2);
  expect(view.dom.textContent).toBe("AlphaBeta");
});

test("format a phrase, follow a heading with a paragraph and split numbered list items", async () => {
  const editor = edit();
  const { view } = editor;
  editor.run(setHeading(2));
  editor.run(setAlignment("center"));
  await userEvent.keyboard("Title{Enter}a phrase");
  const end = view.state.selection.to;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end - 6, end)));
  editor.run(bold);
  editor.run(italic);
  editor.run(underline);
  editor.run(setStyle({ size: 24 }));
  editor.run(setStyle({ colour: "#c223af" }));
  expect(formatting(view.state)).toMatchObject({
    bold: true,
    italic: true,
    underline: true,
    colour: "#c223af",
    size: 24,
    heading: 0,
    align: "left",
  });
  expect(view.dom.querySelector("p strong em u")?.textContent).toBe("phrase");
  await userEvent.keyboard("{ArrowRight}{Enter}");
  editor.run(toggleList("bullet_list"));
  await userEvent.keyboard("Bullet");
  expect(view.dom.querySelector("ul li")?.textContent).toBe("Bullet");
  editor.run(toggleList("ordered_list"));
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}next{Enter}Second");
  const reopened = edit(editor.finish());
  expect(reopened.view.dom.querySelector("h2")?.style.textAlign).toBe("center");
  expect(reopened.view.dom.querySelectorAll("ol li")).toHaveLength(2);
  expect(reopened.view.dom.querySelector("ol li br")).toBeTruthy();
  expect(reopened.view.dom.querySelector("li:last-child")?.textContent).toBe("Second");
  expect(reopened.view.dom.querySelector("p strong em u")?.textContent).toBe("phrase");
});
