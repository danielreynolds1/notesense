import { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { alignments } from "../../model/text";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";
import {
  bold,
  formatting,
  italic,
  setAlignment,
  setHeading,
  setStyle,
  toggleList,
  underline,
} from "./commands";
import type { useTextSession } from "./useTextSession";

type Props = NonNullable<ReturnType<typeof useTextSession>["controls"]>;
const sizes = [8, 10, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 56, 64, 72, 96];
const field =
  "h-10 min-w-0 cursor-pointer rounded-lg border border-line bg-white px-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-accent";
const toggle =
  "inline-flex size-10 cursor-pointer items-center justify-center rounded-lg text-base hover:bg-panel focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent aria-pressed:bg-selection aria-pressed:text-selection-ink aria-pressed:inset-ring aria-pressed:inset-ring-thumbnail-selected";

export function TextToolbar({ state, run, focus, done, pastePlain }: Props) {
  const [open, show] = useState(false);
  const [clipboardHelp, setClipboardHelp] = useState(false);
  const popup = useId();
  const first = useRef<HTMLButtonElement>(null);
  const format = formatting(state);

  const keyDown = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || event.isComposing || !(event.target instanceof Element)) return;
    const inBox = event.target.closest("[data-text-editor]");
    if (!inBox && !event.target.closest("[data-format],[data-history]")) return;
    if (event.key === "Tab" && inBox && !event.shiftKey) {
      event.preventDefault();
      if (open) first.current?.focus();
      else show(true);
    }
    if (event.key === "Escape" && (open || !inBox)) {
      event.preventDefault();
      event.stopPropagation();
      if (open) {
        show(false);
        focus();
      } else done();
    }
  });
  useEffect(() => {
    function closeOnTap(event: PointerEvent) {
      if (event.target instanceof Element && !event.target.closest("[data-format]")) show(false);
    }
    document.addEventListener("keydown", keyDown, true);
    document.addEventListener("pointerdown", closeOnTap, true);
    return () => {
      document.removeEventListener("keydown", keyDown, true);
      document.removeEventListener("pointerdown", closeOnTap, true);
    };
  }, []);
  useLayoutEffect(() => {
    if (open) first.current?.focus();
  }, [open]);

  return (
    <div className="relative flex items-center gap-1.5" data-format="">
      <button
        type="button"
        aria-label="Format text"
        aria-controls={popup}
        aria-expanded={open}
        className="inline-flex h-9 cursor-pointer items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-sm font-medium hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent aria-expanded:bg-selection"
        onClick={() => {
          show(!open);
          if (open) focus();
        }}
      >
        <span className="font-semibold">Aa</span>
        <span className="icon-nav:hidden">Format</span>
        <Icon name="chevron" className="size-4" />
      </button>
      {open && (
        <fieldset
          id={popup}
          aria-label="Text formatting"
          className="absolute top-full left-0 z-20 mt-2 w-[min(292px,calc(100vw-24px))] space-y-2 rounded-xl border border-line bg-white p-3 shadow-lg"
        >
          <div className="flex items-center justify-between">
            <button
              type="button"
              ref={first}
              aria-label="Bold"
              title="Bold"
              className={toggle}
              aria-pressed={format.bold}
              onClick={() => run(bold)}
            >
              <b>B</b>
            </button>
            <button
              type="button"
              aria-label="Italic"
              title="Italic"
              className={toggle}
              aria-pressed={format.italic}
              onClick={() => run(italic)}
            >
              <i>I</i>
            </button>
            <button
              type="button"
              aria-label="Underline"
              title="Underline"
              className={toggle}
              aria-pressed={format.underline}
              onClick={() => run(underline)}
            >
              <u>U</u>
            </button>
            <span className="h-6 w-px bg-line" />
            <button
              type="button"
              aria-label="Bulleted list"
              title="Bulleted list"
              className={toggle}
              aria-pressed={format.list === "bullet_list"}
              onClick={() => run(toggleList("bullet_list"))}
            >
              <Icon name="bullets" />
            </button>
            <button
              type="button"
              aria-label="Numbered list"
              title="Numbered list"
              className={toggle}
              aria-pressed={format.list === "ordered_list"}
              onClick={() => run(toggleList("ordered_list"))}
            >
              <Icon name="numbers" />
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <select
              className={field}
              aria-label="Block style"
              value={format.heading}
              onChange={(event) => run(setHeading(Number(event.target.value)))}
            >
              <option value={0}>Paragraph</option>
              {[1, 2, 3, 4, 5, 6].map((level) => (
                <option key={level} value={level}>
                  Heading {level}
                </option>
              ))}
            </select>
            <select
              className={field}
              aria-label="Alignment"
              value={format.align}
              onChange={(event) => {
                const align = alignments.find((val) => val === event.target.value);
                if (align) run(setAlignment(align));
              }}
            >
              <option value="left">Align left</option>
              <option value="center">Centre</option>
              <option value="right">Align right</option>
              <option value="justify">Justify</option>
            </select>
            <select
              className={field}
              aria-label="Font size"
              value={format.size}
              onChange={(event) => run(setStyle({ size: Number(event.target.value) }))}
            >
              {(sizes.includes(format.size)
                ? sizes
                : [...sizes, format.size].sort((a, b) => a - b)
              ).map((size) => (
                <option key={size} value={size}>
                  {size} px
                </option>
              ))}
            </select>
            <label
              className={
                field +
                " flex items-center gap-2 focus-within:outline-2 focus-within:outline-accent"
              }
            >
              <input
                className="size-7 cursor-pointer"
                type="color"
                aria-label="Text colour"
                value={format.colour}
                onChange={(event) => run(setStyle({ colour: event.target.value }))}
              />
              Colour
            </label>
          </div>
          <button
            type="button"
            className="flex h-9 w-full cursor-pointer items-center justify-center rounded-lg bg-panel font-medium hover:bg-row-hover focus-visible:outline-2 focus-visible:outline-accent"
            onClick={async () => {
              try {
                await pastePlain();
                setClipboardHelp(false);
              } catch {
                setClipboardHelp(true);
                focus();
              }
            }}
          >
            Paste as plain text
          </button>
          {clipboardHelp && (
            <p aria-live="polite" className="text-xs text-muted">
              Use Control or Command + Shift + V in the text box.
            </p>
          )}
        </fieldset>
      )}
      <ActionButton variant="primary" onClick={done}>
        <Icon name="tick" className="size-4" /> Done
      </ActionButton>
    </div>
  );
}
