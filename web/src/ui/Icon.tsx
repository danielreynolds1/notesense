const paths = {
  warning: "M12 3 2 21h20L12 3ZM12 9v5M12 17h.01",
  close: "M6 6l12 12M18 6 6 18",
  move: "M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4m12-8 4 4-4 4",
  width: "M3 12h18M8 7l-5 5 5 5m8-10 5 5-5 5",
  undo: "M9 5 3 11l6 6M3 11h10a7 7 0 0 1 7 7",
  redo: "m15 5 6 6-6 6m6-6H11a7 7 0 0 0-7 7",
  text: "M4 7V4h16v3M12 4v16m-4 0h8",
  select: "M5 3l15 9-7 1 4 7-3 1-4-7-5 5Z",
  rectangle: "M4 7V4h3m3 0h4m3 0h3v3m0 3v4m0 3v3h-3m-3 0h-4m-3 0H4v-3m0-3v-4",
  lasso:
    "M8 17c-3-1-5-3-5-6 0-4 4-7 9-7s9 3 9 7-4 7-9 7m-4 2-2 2m6-4a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z",
  tick: "M4 12l5 5L20 6",
  bullets: "M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1",
  numbers: "M10 6h11M10 12h11M10 18h11M3 4l2-1v5m-1 0h2M3 14q0-2 1.5-2t1 3L3 18h3",
  eraser:
    "m3 14 10-10a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3l-9 9H8l-5-5a1.5 1.5 0 0 1 0-2ZM8 9l8 8M8 21h13",
  pen: "M3 21l3-11 9-4 3 3-4 9-11 3Zm0 0 6.5-6.5M15 6l2.5-3 3.5 3.5L18 9m-5.5 4a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
  highlighter: "m17 3-11 11 4 4L21 7M7 15l-4 4h6l1-1M4 21h16m-10-11 4 4",
  chevron: "m6 9 6 6 6-6",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 13a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2l1-13M10 10v7m4-7v7",
  grip: "M9 5h.01M15 5h.01M9 12h.01M15 12h.01M9 19h.01M15 19h.01",
  up: "M12 20V4M5 11l7-7 7 7",
  down: "M12 4v16M5 13l7 7 7-7",
  rename: "m15 5 4 4m-16 12 5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16Z",
  more: "M5 12h.01M12 12h.01M19 12h.01",
  unlock:
    "M7 10V7a5 5 0 0 1 10 0M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm6 5v1",
  layers: "M2 7 12 2l10 5-10 5L2 7ZM2 12l10 5 10-5M2 17l10 5 10-5",
  minus: "M5 12h14",
  fit: "M8 4H5a1 1 0 0 0-1 1v3m12-4h3a1 1 0 0 1 1 1v3M4 16v3a1 1 0 0 0 1 1h3m12-4v3a1 1 0 0 1-1 1h-3M9 9h6v6H9z",
  reset: "M3 4v5h5M3.5 9a8.5 8.5 0 1 1 .5 7",
  hand: "M7 12V5.5a1.5 1.5 0 0 1 3 0V10m0-5V3.5a1.5 1.5 0 0 1 3 0V10m0-5.5a1.5 1.5 0 0 1 3 0V11m0-4a1.5 1.5 0 0 1 3 0v8a7 7 0 0 1-7 7c-2.5 0-4.2-.9-5.8-3.2l-3.9-6.1a1.6 1.6 0 0 1 2.5-2L7 13v-1",
  centre: "M12 2v4m0 12v4M2 12h4m12 0h4M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM12 12h.01",
  plus: "M12 5v14M5 12h14",
  lock: "M7 10V7a5 5 0 0 1 10 0v3M6 10h12a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-7a2 2 0 0 1 2-2Zm6 5v1",
  eye: "M2 12c2.4-4.4 5.8-7 10-7s7.6 2.6 10 7c-2.4 4.4-5.8 7-10 7S4.4 16.4 2 12Zm13 0a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
  eyeOff:
    "M3 3l18 18M9 5.5a10 10 0 0 1 3-.5c4.2 0 7.6 2.6 10 7a15 15 0 0 1-2.6 3.5M6 6.9A15 15 0 0 0 2 12c2.4 4.4 5.8 7 10 7 1.7 0 3.3-.4 5-1.3M10 10a3 3 0 0 0 4 4",
  page: "M6 2.5h8L20 8v11.5a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2ZM14 3v5h5M8 12h8M8 16h5",
  session:
    "M3 3l18 18M8 5a7 7 0 0 1 11 5 4.5 4.5 0 0 1 1.6 8M5.6 8a7 7 0 0 0-.6 2 4.5 4.5 0 0 0 1.5 8.8h10.8",
};

type IconProps = {
  name: keyof typeof paths;
  className?: string;
};

export function Icon({ name, className = "size-5" }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={`shrink-0 fill-none stroke-current ${className}`}
      viewBox="0 0 24 24"
      strokeWidth={name === "grip" || name === "more" ? 3 : 1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
