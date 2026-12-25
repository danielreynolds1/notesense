import type { ComponentProps, ReactNode } from "react";

const variants = {
  icon: "size-9 enabled:hover:bg-control-hover",
  text: "h-9 px-2.5 enabled:hover:bg-control-hover",
  tool: "relative h-9 px-2 text-readout hover:bg-row-hover aria-pressed:bg-selection aria-pressed:text-selection-ink aria-pressed:inset-ring aria-pressed:inset-ring-selection-line aria-pressed:after:absolute aria-pressed:after:bottom-0.5 aria-pressed:after:w-5 aria-pressed:after:rounded-full aria-pressed:after:border-b-2 compact-tools:h-10 icon-nav:h-12 icon-nav:flex-col icon-nav:gap-0.5",
  primary:
    "h-9 bg-accent px-3 text-white shadow-sm enabled:hover:bg-accent-hover enabled:active:bg-accent-active",
  danger:
    "h-9 bg-red-700 px-3 text-white shadow-sm enabled:hover:bg-red-800 enabled:active:bg-red-900",
};

type ActionButtonProps = Pick<
  ComponentProps<"button">,
  "aria-haspopup" | "aria-expanded" | "aria-pressed" | "onKeyDown"
> & {
  variant: keyof typeof variants;
  label?: string;
  disabled?: boolean;
  children: ReactNode;
} & ({ type?: "button"; onClick: () => void } | { type: "submit"; onClick?: never });

export function ActionButton({
  variant,
  label,
  children,
  type = "button",
  ...props
}: ActionButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      {...props}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default disabled:text-disabled ${variants[variant]}`}
    >
      {children}
    </button>
  );
}
