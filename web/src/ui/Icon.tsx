const paths = {
  layers: "M2 7 12 2l10 5-10 5L2 7ZM2 12l10 5 10-5M2 17l10 5 10-5",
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
  size?: number;
};

export function Icon({ name, size = 18 }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={paths[name]} />
    </svg>
  );
}
