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

// Calculate ambiguity once per catalogue. Only colliding suffixes require
// the full stable ID, even if thousands of pages have the same title.
export function identifiers(rows: readonly Row[]) {
  const titles = new Map<string, string | string[]>();
  for (const { title, id } of rows) {
    const seen = titles.get(title);
    if (!seen) titles.set(title, id);
    else if (typeof seen === "string") titles.set(title, [seen, id]);
    else seen.push(id);
  }
  const result = new Map<string, string>();
  for (const ids of titles.values()) {
    if (typeof ids === "string") continue;
    const suffixes = new Set<string>(),
      repeated = new Set<string>();
    for (const id of ids) {
      const short = id.slice(-6);
      if (suffixes.has(short)) repeated.add(short);
      suffixes.add(short);
    }
    for (const id of ids) {
      const short = id.slice(-6);
      result.set(id, repeated.has(short) ? id : short);
    }
  }
  return result;
}

export function detail(row: Row, ids: ReadonlyMap<string, string>) {
  if (!Number.isFinite(row.editedAt)) return "Unknown edit time · #" + row.id.slice(-6);
  const suffix = ids.get(row.id);
  const date = new Date(row.editedAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  return suffix ? date + " · #" + suffix : date;
}
