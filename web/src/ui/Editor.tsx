import {
  useLayoutEffect,
  useMemo,
  useReducer,
  useState,
  type Dispatch,
  type ReactNode,
} from "react";
import {
  initialiseEditor,
  reduceEditor,
  type EditorAction,
  type EditorState,
} from "../editor/reducer";
import { selectedItems } from "../editor/selection";
import {
  displayTarget,
  layerRows,
  missingAnchors,
  navigationReadout,
  projectedLayers,
} from "../editor/selectors";
import { selectedRevision } from "../model/background";
import type { Page } from "../model/page";
import { HistoryControls } from "./HistoryControls";
import { Icon } from "./Icon";
import { DeleteLayerDialog } from "./layers/DeleteLayerDialog";
import { LayersPanel } from "./layers/LayersPanel";
import { NavigationBar } from "./NavigationBar";
import { newId } from "./newId";
import { DocumentBar } from "./pages/DocumentBar";
import { AnchorMarkers } from "./pages/AnchorWarnings";
import { ReaderLayers } from "./pages/Reader";
import { SelectionControls } from "./SelectionControls";
import { TextToolbar } from "./text/TextToolbar";
import { useTextSession } from "./text/useTextSession";
import { ToolBar } from "./ToolBar";
import { usePageHistory } from "./usePageHistory";
import type { RenderItem } from "./viewport/LayerStack";
import { PageViewport } from "./viewport/PageViewport";

type EditorProps = {
  initialPage: Page;
  renderItem?: RenderItem;
};

export function Editor({ initialPage, renderItem }: EditorProps) {
  const [state, send] = useReducer(reduceEditor, initialPage, initialiseEditor);
  return <EditorSurface state={state} send={send} renderItem={renderItem} />;
}

type SurfaceProps = {
  state: EditorState;
  send: Dispatch<EditorAction>;
  renderItem?: RenderItem | undefined;
  registerFinish?: (finish: () => void) => () => void;
  header?: ReactNode;
  reader?: ReactNode;
  focusCanvas?: boolean;
};

export function EditorSurface({
  state,
  send,
  renderItem,
  registerFinish,
  header,
  reader,
  focusCanvas,
}: SurfaceProps) {
  const { page, view, text, revisionId } = state;
  const [panel, setPanel] = useState(true);
  const current = page.layers.find((layer) => layer.id === state.selectedLayerId);
  const editing = useTextSession(text, view, send);
  useLayoutEffect(() => registerFinish?.(editing.finish), [registerFinish, editing.finish]);
  const { dispatch } = editing;
  const history = usePageHistory(state, dispatch, editing.local, !!reader);
  const root = history.root;
  useLayoutEffect(() => {
    if (focusCanvas)
      root.current
        ?.querySelector<HTMLElement>('[role="application"]')
        ?.focus({ preventScroll: true });
  }, [focusCanvas, root]);
  const layers = useMemo(
    () => projectedLayers({ page, view, text, revisionId }),
    [page, view, text, revisionId],
  );
  const target = reader ? undefined : displayTarget(state);
  const missing = useMemo(() => missingAnchors({ page, revisionId }), [page, revisionId]);
  return (
    <main
      ref={history.root}
      data-panel={panel ? "open" : "closed"}
      className="grid h-dvh grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto_auto_minmax(0,1fr)_auto] bg-white text-sm text-ink antialiased [grid-template-areas:'header_header'_'tools_tools'_'document_document'_'canvas_layers'_'nav_nav'] stacked:grid-cols-1 stacked:grid-rows-[auto_auto_auto_minmax(0,1fr)_auto_min(224px,36dvh)] stacked:[grid-template-areas:'header'_'tools'_'document'_'canvas'_'nav'_'layers'] stacked:data-[panel=closed]:grid-rows-[auto_auto_auto_minmax(0,1fr)_auto_0px]"
      aria-label="NoteSense editor"
    >
      <header
        data-shared={!!page.reader}
        className="flex min-h-16 items-center gap-5 border-b border-line px-6 whitespace-nowrap [grid-area:header] data-[shared=true]:flex-wrap data-[shared=true]:gap-y-0 data-[shared=true]:pt-1 stacked:min-h-14 stacked:gap-3 stacked:px-3 compact-header:gap-2 compact-header:px-2"
      >
        <div className="flex shrink-0 items-center gap-2 text-xl font-bold tracking-tight stacked:gap-1 stacked:text-lg compact-header:text-base">
          <img src="/notesense.svg" className="size-8 stacked:size-7" alt="" />
          <span className="icon-nav:sr-only">NoteSense</span>
        </div>
        {header ?? (
          <>
            <h1 className="inline-flex items-center gap-2 border-l border-line pl-5 text-base font-medium stacked:pl-3 stacked:text-sm compact-header:pl-2 compact-header:text-xs">
              <Icon name="page" className="size-5 text-muted stacked:hidden" /> Untitled page
            </h1>
            <span
              className="ml-auto inline-flex items-center gap-2 text-xs font-normal text-muted stacked:gap-1"
              title="Reloading clears this page"
            >
              <Icon name="session" className="size-4 compact-header:hidden" /> Temporary page
            </span>
          </>
        )}
        {page.reader && (
          <div className="flex min-w-0 basis-full items-center justify-between gap-1 border-t border-line py-1 text-xs text-readout">
            <output
              id="layer-status"
              aria-label="Writing destination"
              aria-live="polite"
              className="min-w-0 wrap-anywhere whitespace-normal"
            >
              {current?.by ? (
                <>
                  <strong>
                    {current.by.author.name} ·{" "}
                    {current.by.audience === "shared" ? "Shared" : "Only me"}
                  </strong>{" "}
                  · {current.name}
                  {!current.visible && " · Hidden. Show to edit."}
                  {current.locked && " · Locked. Unlock to edit."}
                </>
              ) : (
                <>Choose or add your own layer to write.</>
              )}
            </output>
            <button
              type="button"
              aria-expanded={panel}
              onClick={() => {
                setPanel(!panel);
                if (panel)
                  root.current?.querySelector<HTMLElement>('[role="application"]')?.focus();
                else
                  requestAnimationFrame(() =>
                    root.current
                      ?.querySelector<HTMLElement>('[aria-label="Add Shared layer"]')
                      ?.focus(),
                  );
              }}
              className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 rounded-lg px-2 font-medium hover:bg-panel focus-visible:outline-2 focus-visible:outline-accent"
            >
              <Icon name="layers" className="size-4" />
              {panel ? "Close layers" : "Open layers"}
            </button>
          </div>
        )}
      </header>
      {reader ?? (
        <ToolBar
          readOnly={!!page.reader && !target}
          tools={state.tools}
          onAction={dispatch}
          history={<HistoryControls {...history.controls} />}
        >
          {editing.controls ? (
            <TextToolbar key={text?.id} {...editing.controls} />
          ) : state.tools.selected === "select" || state.selection ? (
            <SelectionControls
              layerId={state.selectedLayerId}
              tools={state.tools}
              items={selectedItems(target, state.selection)}
              onAction={dispatch}
            />
          ) : null}
        </ToolBar>
      )}
      {page.background.kind === "document" && revisionId && (
        <DocumentBar
          background={page.background}
          revisionId={revisionId}
          dispatch={dispatch}
          view={view}
          selection={target && !state.activeEdit && !text ? state.selection : null}
          items={selectedItems(target, state.selection)}
          missing={missing}
        />
      )}
      {/* Unmount captured pointers and pending frames even for a round trip
          back to the same revision in a single render. */}
      <PageViewport
        key={state.revisionVisit}
        revision={selectedRevision(page.background, revisionId)}
        view={view}
        editing={editing.surface}
        selection={state.selection}
        layers={layers}
        renderItem={renderItem}
        tools={state.tools}
        target={target}
        activeEdit={state.activeEdit}
        onInput={dispatch}
      />
      {!!missing.length && <AnchorMarkers missing={missing} view={view} />}
      {reader ? (
        <ReaderLayers rows={layerRows(state)} />
      ) : (
        panel && (
          <LayersPanel
            shared={!!page.reader}
            rows={layerRows(state)}
            onDelete={history.requestDelete}
            editingBlocked={state.tools.selected !== "pan" && !target}
            onAdd={(audience) =>
              dispatch({
                type: "layer/add",
                id: (page.reader ? page.reader.id + "_" : "") + newId(),
                ...(audience && { audience }),
              })
            }
            onAction={dispatch}
          />
        )
      )}
      <NavigationBar
        tools={state.tools}
        readout={navigationReadout(state.view)}
        onZoom={(direction) => dispatch({ type: "view/zoom", direction })}
        onFit={() => dispatch({ type: "view/fit" })}
        onReset={() => dispatch({ type: "view/reset" })}
      />
      {history.removal && (
        <DeleteLayerDialog
          name={history.removal.name}
          recovery={history.removal.history?.direction === "undo" ? "Redo" : "Undo"}
          onCancel={() => history.resolve(false)}
          onConfirm={() => history.resolve(true)}
        />
      )}
    </main>
  );
}
