import { createRoot } from "react-dom/client";
import type { Page } from "../../src/model/page";
import { Editor } from "../../src/ui/Editor";
import "../../src/styles.css";
import { probe, type StackProps } from "./renderers";
import { colourPage, densePage } from "./workload";

const root = createRoot(document.body.appendChild(document.createElement("div")));
const frame = () =>
  new Promise<number>((resolve) => requestAnimationFrame(() => resolve(performance.now())));
type Sample = { commit: number; frame: number };

// A layout effect runs after the SVG DOM update or Canvas draw calls. The next animation
// frame is a presentation opportunity, not a measurement of the display hardware.
async function time(
  send: () => void,
  ready: (props: StackProps) => boolean = () => true,
): Promise<Sample> {
  const start = performance.now();
  const commit = await new Promise<number>((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error("No render after " + send)), 5000);
    probe.committed = (props) => {
      if (!ready(props)) return;
      probe.committed = null;
      clearTimeout(timeout);
      resolve(performance.now() - start);
    };
    send();
  });
  return { commit, frame: (await frame()) - start };
}

async function mount(page: Page, key: string) {
  await frame();
  const first = await time(
    () => root.render(<Editor key={key} initialPage={page} />),
    ({ layers }) => layers.length > 0,
  );
  const surface = document.querySelector<HTMLElement>('[role="application"]');
  if (!surface) throw new Error("Missing editor surface");
  const { x, y, width, height } = surface.getBoundingClientRect();
  if (width !== 840 || height !== 600)
    throw new Error("Unexpected viewport " + width + " x " + height);
  // Synthetic IDs cannot acquire capture. All events go directly to the measured surface.
  surface.setPointerCapture = () => {};
  function pointer(type: string, dx: number, dy: number) {
    surface?.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerType: "mouse",
        button: 0,
        pointerId: 1,
        isPrimary: true,
        clientX: x + width / 2 + dx,
        clientY: y + height / 2 + dy,
      }),
    );
  }
  function wheel(deltaY: number) {
    surface?.dispatchEvent(
      new WheelEvent("wheel", {
        clientX: x + width / 2,
        clientY: y + height / 2,
        deltaY,
        cancelable: true,
      }),
    );
  }
  return { first, pointer, wheel };
}

function click(name: string) {
  const control = Array.from(document.querySelectorAll("button")).find(
    (button) => (button.ariaLabel ?? button.textContent).trim() === name,
  );
  if (!control) throw new Error("Missing button " + name);
  control.click();
}

async function navigation({ pointer, wheel }: Awaited<ReturnType<typeof mount>>) {
  const pan: Sample[] = [];
  const zoom: Sample[] = [];
  pointer("pointerdown", 0, 0);
  for (let i = 1; i <= 24; i++) {
    const offset = Math.min(i, 24 - i);
    pan.push(await time(() => pointer("pointermove", offset * 6, offset * 3)));
  }
  pointer("pointerup", 0, 0);
  for (let i = 0; i < 24; i++) zoom.push(await time(() => wheel(i % 2 ? 100 : -100)));
  return { pan, zoom };
}

async function curve({ pointer }: Awaited<ReturnType<typeof mount>>) {
  await time(() => click("Pen"));
  const press = await time(
    () => pointer("pointerdown", -300, 0),
    (p) => !!p.draft,
  );
  const commits: number[] = [];
  const intervals: number[] = [];
  const sent: number[] = [];
  let count = 0;
  probe.committed = ({ draft }) => {
    const stroke = draft?.stroke?.item;
    if (stroke?.kind !== "stroke") return;
    count = stroke.points.length;
    const started = sent[(count - 1) / 10 - 1];
    if (started === undefined) throw new Error("Unexpected preview length " + count);
    commits.push(performance.now() - started);
  };
  for (let batch = 0; batch < 60; batch++) {
    const start = performance.now();
    sent.push(start);
    for (let i = 1; i <= 10; i++) {
      const n = batch * 10 + i;
      pointer("pointermove", n - 300, 60 * Math.sin((n * Math.PI) / 60));
    }
    intervals.push((await frame()) - start);
  }
  await frame();
  probe.committed = null;
  const release = await time(
    () => pointer("pointerup", 301, 0),
    ({ draft, layers }) => {
      const stroke = layers.at(-1)?.items.at(-1)?.item;
      return (
        !draft &&
        stroke?.kind === "stroke" &&
        stroke.points.length === 602 &&
        stroke.points.at(-1)?.x === 301
      );
    },
  );
  return { press, commits, intervals, release, points: count };
}

async function run(renderer: typeof probe.renderer) {
  probe.renderer = renderer;
  const scene = await mount(densePage(), "dense");
  const normal = await navigation(scene);
  for (let i = 0; i < 4; i++) await time(() => scene.wheel(-100));
  const doubled = await navigation(scene);
  await time(() => click("Reset view"));
  const hide = await time(() => click("Hide Review"));
  const show = await time(() => click("Show Review"));
  const ink = await curve(scene);

  const { pointer } = await mount(colourPage(), "colour");
  await time(() => click("Pen"));
  const taps = await time(
    () => {
      for (let i = 0; i < 24; i++) {
        pointer("pointerdown", i * 20 - 240, -100);
        pointer("pointerup", i * 20 - 240, -100);
      }
    },
    ({ layers }) => layers.at(-1)?.items.length === 27,
  );
  return { first: scene.first, normal, doubled, hide, show, ink, taps };
}

Object.assign(window, { run });
