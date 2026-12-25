import type { Library, Row } from "../../library/library";
import type { Session } from "../../library/session";

export function status(session: Session) {
  if (session.state.text) return "Finish text to save";
  if (session.failure) return "Save failed";
  if (session.readOnly) return "Read-only";
  if (session.dirty) return "Saving";
  return session.base ? "Saved locally" : "Temporary page";
}

export function feedback(library: Library, active: Session) {
  const primary =
    library.unavailable && !active.state.text ? "Storage unavailable" : status(active);
  const others = [...library.sessions.values()].filter(
    (session) => session !== active && session.dirty,
  );
  const failed = others.some((session) => session.failure);
  const warning = others.length
    ? others.length + (failed ? " unsaved" : " saving")
    : active.placeFailed
      ? "View not saved"
      : active.state.text && active.failure
        ? "Save failed"
        : library.notice
          ? "Notice"
          : "";
  return {
    primary,
    warning,
    alert: !!(
      failed ||
      library.unavailable ||
      active.failure ||
      active.placeFailed ||
      library.notice
    ),
  };
}

export function detail(row: Row, rows: Row[]) {
  if (!Number.isFinite(row.editedAt)) return "Unknown edit time · #" + row.id.slice(-6);
  const peers = rows.filter((other) => other.title === row.title && other.id !== row.id);
  let length = 6;
  while (
    length < row.id.length &&
    peers.some((other) => other.id.slice(-length) === row.id.slice(-length))
  )
    length++;
  const date = new Date(row.editedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return peers.length ? date + " · #" + row.id.slice(-length) : date;
}
