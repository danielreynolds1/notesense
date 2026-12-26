import { useCallback, useEffect, useSyncExternalStore } from "react";
import type { EditorAction } from "../editor/reducer";
import type { Library } from "../library/library";
import { EditorSurface } from "./Editor";
import { ActionButton } from "./ActionButton";
import { PageHeader } from "./pages/PageHeader";
import { ReaderBar } from "./pages/Reader";
import { usePageLifetime } from "./usePageLifetime";

export function LibraryEditor({ library }: { library: Library }) {
  useSyncExternalStore(library.subscribe, library.snapshot);
  usePageLifetime(library);
  useEffect(() => {
    void library.start();
  }, [library]);
  const { active, activation } = library;
  const send = useCallback(
    (action: EditorAction) => library.dispatch(activation, action),
    [library, activation],
  );
  if (!active)
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-4 bg-panel text-ink">
        <img src="/notesense.svg" className="size-10" alt="NoteSense" />
        <output>Opening your pages…</output>
        <ActionButton variant="text" onClick={() => library.create()}>
          Start a separate page
        </ActionButton>
      </main>
    );
  return (
    <EditorSurface
      key={activation}
      state={active.state}
      send={send}
      registerFinish={library.registerFinish}
      focusCanvas={activation > 1}
      header={<PageHeader library={library} active={active} />}
      reader={
        active.readOnly ? (
          <ReaderBar
            recovery={active.base?.recovery}
            conflict={active.dirty}
            copy={() => void library.copy(active.id, activation)}
          />
        ) : undefined
      }
    />
  );
}
