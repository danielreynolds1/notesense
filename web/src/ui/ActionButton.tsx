import type { ReactNode } from "react";

const variants = {
  icon: "size-9 enabled:hover:bg-control-hover",
  text: "h-9 px-2.5 enabled:hover:bg-control-hover",
  primary:
    "h-9 bg-accent px-3 text-white shadow-sm enabled:hover:bg-accent-hover enabled:active:bg-accent-active",
};

type ActionButtonProps = {
  variant: keyof typeof variants;
  label?: string;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
};

export function ActionButton({ variant, label, disabled, onClick, children }: ActionButtonProps) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 rounded-lg text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-default disabled:text-disabled ${variants[variant]}`}
    >
      {children}
    </button>
  );
}
