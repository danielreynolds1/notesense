import { useReducer } from "react";
import { initialiseEditor, reduceEditor } from "../editor/reducer";
import { editTarget, layerRows, navigationReadout, projectedItems } from "../editor/selectors";
import type { Page } from "../model/page";
import { Icon } from "./Icon";
import { LayersPanel } from "./layers/LayersPanel";
import { NavigationBar } from "./NavigationBar";
import { newId } from "./newId";
import { LayerStack, type RenderItem } from "./viewport/LayerStack";
import { PageViewport } from "./viewport/PageViewport";
import "./editor.css";

type EditorProps = {
  initialPage: Page;
  renderItem?: RenderItem;
};

export function Editor({ initialPage, renderItem }: EditorProps) {
  const [state, dispatch] = useReducer(reduceEditor, initialPage, initialiseEditor);
  return (
    <main className="editor" aria-label="NoteSense editor">
      <header className="editor-header">
        <div className="brand">
          <img src="/notesense.svg" width="34" height="34" alt="" />
          NoteSense
        </div>
        <h1>
          <Icon name="page" /> Untitled page
        </h1>
        <span className="session-note" title="Reloading clears this page">
          <Icon name="session" size={17} /> Session only
        </span>
      </header>
      <PageViewport view={state.view} onInput={dispatch}>
        <LayerStack items={projectedItems(state)} renderItem={renderItem} />
      </PageViewport>
      <LayersPanel
        rows={layerRows(state)}
        activeName={editTarget(state)?.name}
        onAdd={() => dispatch({ type: "layer/add", id: newId() })}
        onSelect={(id) => dispatch({ type: "layer/select", id })}
        onToggle={(id) => dispatch({ type: "layer/toggle", id })}
      />
      <NavigationBar
        readout={navigationReadout(state.view)}
        onZoom={(direction) => dispatch({ type: "view/zoom", direction })}
        onFit={() => dispatch({ type: "view/fit" })}
        onReset={() => dispatch({ type: "view/reset" })}
      />
    </main>
  );
}
