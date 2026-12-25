import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { EditorAction } from "../editor/reducer";
import type { Library } from "../library/library";
import { EditorSurface } from "./Editor";

export function LibraryEditor({ library }: { library: Library }) {
  useSyncExternalStore(library.subscribe, library.snapshot);
  useEffect(() => {
    void library.start();
  }, [library]);
  const { active, activation } = library;
  const send = useCallback(
    (action: EditorAction) => library.dispatch(activation, action),
    [library, activation],
  );
  if (!active) return <output>Opening your pages…</output>;
  return (
    <EditorSurface
      key={activation}
      state={active.state}
      send={send}
      registerFinish={library.registerFinish}
    />
  );
}
