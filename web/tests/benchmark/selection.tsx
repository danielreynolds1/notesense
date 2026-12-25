import { createRoot } from "react-dom/client";
import { updateLayer, type NoteItem } from "../../src/model/page";
import { createTextBox, type TextDocument } from "../../src/model/text";
import { Editor } from "../../src/ui/Editor";
import { measureTextHeight } from "../../src/ui/text/layout";
import { readDocument } from "../../src/ui/text/schema";
import "../../src/styles.css";
import { densePage } from "./workload";

const frame = () =>
  new Promise<number>((resolve) => requestAnimationFrame(() => resolve(performance.now())));

function mixedPage() {
  return updateLayer(densePage(), "notes", (layer) => {
    const items: NoteItem[] = [];
    layer.items.forEach((item, i) => {
      items.push(item);
      if (i % 100 !== 49) return;
      const n = Math.floor(i / 100);
      const doc: TextDocument = {
        type: "doc",
        content: [
          {
            type: "paragraph",
            attrs: { align: "left" },
            content: [{ type: "text", text: "Topic " + n, marks: [{ type: "bold" }] }],
          },
        ],
      };
      const left = -360 + (n % 6) * 130;
      const top = -260 + Math.floor(n / 6) * 120;
      const height = measureTextHeight(readDocument(doc), 108);
      items.push(
        createTextBox("caption-" + n, { left, top, right: left + 108, bottom: top + height }, doc),
      );
    });
    return { ...layer, items };
  });
}

// The three outside edges wobble in empty margins. A straight right edge
// makes the expected IDs independent of the production lasso algorithm.
function trace(right: number) {
  const points = [];
  for (let side = 0; side < 4; side++) {
    for (let step = 1; step <= 80; step++) {
      const t = step / 80;
      const wobble = step === 80 ? 0 : Math.sin(step) * 2;
      const x = (right + 410) * t;
      const y = 576 * t;
      if (side === 0) points.push({ x: -410 + x, y: -288 + wobble });
      if (side === 1) points.push({ x: right, y: -288 + y });
      if (side === 2) points.push({ x: right - x, y: 288 + wobble });
      if (side === 3) points.push({ x: -410 + wobble, y: 288 - y });
    }
  }
  return points;
}

function pagePointer() {
  const surface = document.querySelector<HTMLElement>('[role="application"]');
  if (!surface) throw new Error("Missing editor surface");
  const rect = surface.getBoundingClientRect();
  if (rect.width !== 840 || rect.height !== 600) throw new Error("Unexpected canvas size");
  // Synthetic pointer IDs cannot acquire capture. Dispatch directly to this surface.
  surface.setPointerCapture = () => {};
  return (type: string, x: number, y: number) =>
    surface.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        isPrimary: true,
        pointerId: 1,
        pointerType: "mouse",
        button: 0,
        clientX: rect.x + 420 + x,
        clientY: rect.y + 300 + y,
      }),
    );
}

async function sample(send: () => void, ready: () => boolean) {
  const start = performance.now();
  const commit = await new Promise<number>((resolve, reject) => {
    const observer = new MutationObserver(() => {
      const elapsed = performance.now() - start;
      if (!ready()) return;
      observer.disconnect();
      clearTimeout(timer);
      resolve(elapsed);
    });
    const timer = setTimeout(() => {
      observer.disconnect();
      reject(new Error("Missing selection update"));
    }, 5000);
    observer.observe(document.body, { attributes: true, childList: true, subtree: true });
    send();
  });
  return { commit, frame: (await frame()) - start };
}

function verify(expected: string[]) {
  const selected = document.querySelectorAll("[data-selected-id]");
  if (
    selected.length !== expected.length ||
    expected.some((id, i) => selected[i]?.getAttribute("data-selected-id") !== id)
  )
    throw new Error(
      "Incorrect selection, expected " + expected.length + " items, got " + selected.length,
    );
}

async function lasso(right: number, expected: string[]) {
  const pointer = pagePointer();
  const preview = [];
  const points = trace(right);
  pointer("pointerdown", -410, -288);
  await frame();
  await frame();
  for (let end = 16; end <= points.length; end += 16) {
    const batch = points.slice(end - 16, end);
    preview.push(
      await sample(
        () => {
          for (const { x, y } of batch) pointer("pointermove", x, y);
        },
        () =>
          document.querySelector<SVGPolygonElement>("[data-enclosure] polygon")?.points
            .numberOfItems ===
          end + 1,
      ),
    );
  }
  verify(expected);
  const release = await sample(
    () => pointer("pointerup", -410, -288),
    () => !document.querySelector("[data-enclosure]"),
  );
  verify(expected);
  return { preview, release };
}

async function sweep(y: number) {
  const pointer = pagePointer();
  pointer("pointerdown", -410, y);
  pointer("pointermove", 410, y);
  pointer("pointerup", 410, y);
  await frame();
  await frame();
}

function mount() {
  const page = mixedPage();
  const notes = page.layers.find((layer) => layer.id === "notes");
  if (!notes) throw new Error("Missing Notes");
  const expected = (right: number) =>
    notes.items.filter((item) => item.bounds.right <= right).map((item) => item.id);
  const left = expected(0),
    all = expected(410);
  createRoot(document.body.appendChild(document.createElement("div"))).render(
    <Editor initialPage={page} />,
  );
  return { left, all };
}

Object.assign(window, { mount, lasso, sweep });
