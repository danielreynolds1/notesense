import type { ComponentProps, KeyboardEvent } from "react";
import type { LayerRowData } from "../../editor/selectors";
import { ActionButton } from "../ActionButton";
import { Icon } from "../Icon";

export type LayerCommand = "rename" | "moveUp" | "moveDown" | "lock" | "delete";

type LayerActionsMenuProps = {
  layer: LayerRowData;
  open: boolean;
  onOpen: () => void;
  onDismiss: () => void;
  onClose: () => void;
  onChoose: (command: LayerCommand) => void;
};

type MenuItemProps = {
  label: string;
  icon: ComponentProps<typeof Icon>["name"];
  disabled?: boolean;
  onClick: () => void;
};

function MenuItem({ label, icon, onClick, disabled }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      tabIndex={-1}
      disabled={disabled}
      className="flex w-full cursor-pointer items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium focus-visible:bg-selection focus-visible:text-selection-ink focus-visible:outline-hidden enabled:hover:bg-row-hover disabled:cursor-default disabled:text-disabled"
      onClick={onClick}
    >
      <Icon name={icon} className="size-4" />
      {label}
    </button>
  );
}

function focusFirstAction(menu: HTMLDivElement | null) {
  menu?.querySelector<HTMLButtonElement>("button:enabled")?.focus();
}

function navigateMenu(event: KeyboardEvent<HTMLDivElement>) {
  const items = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:enabled'),
  );
  const index = items.findIndex((item) => item === event.target);
  const last = items.length - 1;
  const next: Record<string, number> = {
    ArrowUp: index > 0 ? index - 1 : last,
    ArrowDown: index < last ? index + 1 : 0,
    Home: 0,
    End: last,
  };
  const target = next[event.key];
  if (target === undefined) return;
  event.preventDefault();
  items[target]?.focus();
}

export function LayerActionsMenu({
  layer,
  open,
  onOpen,
  onDismiss,
  onClose,
  onChoose,
}: LayerActionsMenuProps) {
  const label =
    "Actions for " +
    layer.name +
    (layer.by
      ? " · " +
        layer.by.author.name +
        " · " +
        (layer.by.audience === "shared" ? "Shared" : "Only me")
      : "");

  return (
    <div
      className={open ? "[anchor-name:--layer-actions]" : undefined}
      onBlur={(event) => {
        if (open && !event.currentTarget.contains(event.relatedTarget)) onDismiss();
      }}
    >
      <ActionButton
        variant="icon"
        label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={open ? onClose : onOpen}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            onOpen();
          }
        }}
      >
        <Icon name="more" />
      </ActionButton>
      {open && (
        <div
          ref={focusFirstAction}
          role="menu"
          tabIndex={-1}
          aria-label={label}
          className="fixed top-3 right-3 z-10 my-1 max-h-[45dvh] w-44 overflow-y-auto rounded-xl border border-line bg-white p-1 text-ink shadow-lg [position-anchor:--layer-actions] [position-try-fallbacks:flip-block] supports-[position-anchor:--layer-actions]:top-[anchor(bottom)] supports-[position-anchor:--layer-actions]:right-[anchor(right)]"
          onKeyDown={(event) => {
            if (event.key === "Escape" || (event.key === "Tab" && event.shiftKey)) {
              event.preventDefault();
              onClose();
            } else navigateMenu(event);
          }}
        >
          <MenuItem
            label="Rename"
            disabled={!!layer.by && !layer.canDelete}
            icon="rename"
            onClick={() => onChoose("rename")}
          />
          <MenuItem
            label="Move up"
            icon="up"
            disabled={!layer.moveUp}
            onClick={() => onChoose("moveUp")}
          />
          <MenuItem
            label="Move down"
            icon="down"
            disabled={!layer.moveDown}
            onClick={() => onChoose("moveDown")}
          />
          <MenuItem
            label={layer.locked ? "Unlock" : "Lock"}
            icon={layer.locked ? "unlock" : "lock"}
            onClick={() => onChoose("lock")}
          />
          <div className="mt-1 border-t border-line pt-1 text-red-700">
            <MenuItem
              label="Delete"
              icon="trash"
              disabled={!layer.canDelete}
              onClick={() => onChoose("delete")}
            />
          </div>
        </div>
      )}
    </div>
  );
}
