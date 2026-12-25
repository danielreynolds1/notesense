import { useEffect } from "react";
import type { Library } from "../library/library";

export function usePageLifetime(library: Library) {
  useEffect(() => {
    function warn(event: BeforeUnloadEvent) {
      if (!library.unsafe) return;
      event.preventDefault();
      event.returnValue = true;
    }
    let warning = false;
    function update() {
      if (warning === library.unsafe) return;
      warning = !warning;
      if (warning) window.addEventListener("beforeunload", warn);
      else window.removeEventListener("beforeunload", warn);
    }
    function resume() {
      if (!document.hidden) void library.resume();
    }
    function visibility() {
      if (document.hidden) library.flush();
      else resume();
    }
    const unsubscribe = library.subscribe(update);
    update();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("focus", resume);
    window.addEventListener("pageshow", resume);
    return () => {
      unsubscribe();
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("focus", resume);
      window.removeEventListener("pageshow", resume);
    };
  }, [library]);
}
