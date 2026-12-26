import { useState } from "react";
import type { AccountSync } from "../../sync/account";
import type { Head } from "../../sync/protocol";
import type { Operation } from "../../sync/queue";
import { ActionButton } from "../ActionButton";

type Row = { id: string; title: string; head?: Head; op?: Operation };

function listed(sync: AccountSync) {
  const rows = new Map<string, Row>();
  for (const [id, head] of sync.trash) {
    if (head.expiresAt! > sync.library.now()) rows.set(id, { id, head, title: head.title });
  }
  for (const [id, queue] of sync.queues) {
    const op = queue.operations.at(-1);
    if (!op || op.kind === "save") continue;
    const title = sync.library.catalogue.get(id)?.title ?? op.title ?? "#" + id.slice(-6);
    rows.set(id, { id, title, op });
  }
  return [...rows.values()].sort(
    (a, b) =>
      (b.head?.expiresAt ?? Infinity) - (a.head?.expiresAt ?? Infinity) || a.id.localeCompare(b.id),
  );
}

export function AccountTrash({ sync }: { sync: AccountSync }) {
  const [limit, show] = useState(20);
  const rows = listed(sync);
  return (
    <details className="border-t border-line pt-2">
      <summary className="cursor-pointer rounded-lg px-2 py-2 font-medium text-readout hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent">
        Trash ({rows.length})
      </summary>
      <p className="px-3 py-2 text-xs text-muted">
        {!rows.length && "Trash is empty. "}The 30 days start when the account accepts removal.
        Restoration needs server confirmation.
      </p>
      <ul aria-label="Trashed pages">
        {rows.slice(0, limit).map(({ id, title, op, head }) => {
          const conflict = sync.conflicts.has(id);
          return (
            <li key={id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
              <div className="min-w-0">
                <p className="font-medium">{title}</p>
                <p className="text-xs text-muted">#{id.slice(-6)}</p>
                <output className="block text-xs text-muted">
                  {conflict
                    ? "Review conflict before continuing"
                    : op?.kind === "trash"
                      ? "Removal pending"
                      : op?.kind === "restore"
                        ? "Restore pending"
                        : head && "Expires " + new Date(head.expiresAt!).toLocaleString()}
                </output>
              </div>
              {!conflict && op?.kind === "trash" && !op.submitted && !sync.sending.has(id) && (
                <ActionButton
                  variant="text"
                  label={"Cancel removal of " + title}
                  onClick={() => void sync.trashAction({ id, mutation: op.mutation })}
                >
                  Cancel removal
                </ActionButton>
              )}
              {!conflict && head && (
                <ActionButton
                  variant="text"
                  label={"Restore " + title}
                  disabled={sync.library.managing || sync.waiting(id)}
                  onClick={() => void sync.trashAction(head)}
                >
                  Restore
                </ActionButton>
              )}
            </li>
          );
        })}
      </ul>
      {limit < rows.length && (
        <ActionButton variant="text" onClick={() => show(limit + 20)}>
          Show more removed pages
        </ActionButton>
      )}
    </details>
  );
}
