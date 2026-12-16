// mount(el, opts): puts an Excalidraw editor in an element and hands back a
// controller. The R htmlwidget, the standalone site and denr's Sketch panel
// all go through this one function.
import React, { useMemo } from "react";
import { createRoot } from "react-dom/client";
import {
  Excalidraw,
  MainMenu,
  CaptureUpdateAction,
  getSceneVersion,
  restore,
  serializeAsJSON,
} from "@excalidraw/excalidraw";
import { sceneData, placeRight, swapChart, debounce } from "./scene.js";
import { exportScene } from "./export.js";
import { diagramFromMermaid, codeToCanvas } from "./diagram/mermaid.js";
import { syncDrawing } from "./diagram/sync.js";
import { diagramsIn, diagramTag } from "./diagram/canvas.js";
import { mathToScene, mathOf } from "./math.js";
import { ExtrasSidebar, ExtrasTrigger } from "../extras/sidebar.jsx";

/** Scene JSON (text or object) -> { elements, appState, files }, repaired by Excalidraw. */
export const parseScene = (scene) => restore(sceneData(scene), null, null);

function Editor({ opts, ctrl, onApi, onChange }) {
  const extras = opts.extras ? (opts.extras === true ? {} : opts.extras) : null;
  const initialData = useMemo(() => {
    const s = parseScene(opts.scene);
    return {
      elements: s.elements,
      files: s.files,
      appState: {
        ...s.appState,
        viewModeEnabled: opts.mode === "view",
        zenModeEnabled: !!opts.zen,
        gridModeEnabled: !!opts.grid,
        theme: opts.theme || "light",
        ...(opts.initialViewport ? {
          scrollX: opts.initialViewport.scrollX,
          scrollY: opts.initialViewport.scrollY,
          zoom: { value: opts.initialViewport.zoom },
        } : {}),
      },
      libraryItems: opts.libraryItems,
      scrollToContent: !opts.initialViewport,
    };
  }, []);
  return (
    <div className="scratchy-editor" style={{ height: "100%", width: "100%" }}>
      <Excalidraw
        initialData={initialData}
        excalidrawAPI={(api) => api && onApi(api)}
        onChange={onChange}
        onLibraryChange={opts.onLibraryChange}
        onLinkOpen={(element, event) => openLink(opts, ctrl, element, event)}
        handleKeyboardGlobally={false}
        viewModeEnabled={opts.mode === "view"}
        langCode={opts.langCode}
        name={opts.name}
        renderTopRightUI={extras ? () => <ExtrasTrigger cfg={extras} /> : undefined}
        UIOptions={{ canvasActions: { saveToActiveFile: false, loadScene: opts.mode !== "view", ...(opts.canvasActions || {}) } }}
      >
        <MainMenu>
          {menuItems(opts.menu, ctrl)}
          {opts.menu?.length ? <MainMenu.Separator /> : null}
          {opts.canvasActions?.loadScene === false ? null : <MainMenu.DefaultItems.LoadScene />}
          <MainMenu.DefaultItems.Export />
          <MainMenu.DefaultItems.SaveAsImage />
          <MainMenu.DefaultItems.ClearCanvas />
          <MainMenu.Separator />
          <MainMenu.DefaultItems.ToggleTheme />
          <MainMenu.DefaultItems.ChangeCanvasBackground />
        </MainMenu>
        {extras ? <ExtrasSidebar ctrl={ctrl} cfg={extras} /> : null}
      </Excalidraw>
    </div>
  );
}

// scratchy:// links mean nothing to a browser, so they never open a window. The
// host's onLinkOpen(link, { element, event }) returns true when it handled a link.
const SCRATCHY_LINK = /^scratchy:\/\//i;
function openLink(opts, ctrl, element, event) {
  const link = element.link || "";
  const handled = opts.onLinkOpen?.(link, { element, event: event.detail?.nativeEvent, ctrl });
  if (handled === true || SCRATCHY_LINK.test(link)) event.preventDefault();
}

// Host items for the main menu, given as plain objects so callers need no React.
function menuItems(items, ctrl) {
  if (!items) return null;
  if (typeof items === "function") return items(ctrl);
  return items.map((it, i) => it.separator
    ? <MainMenu.Separator key={i} />
    : <MainMenu.Item key={i} onSelect={() => it.onSelect(ctrl)} shortcut={it.shortcut}>{it.label}</MainMenu.Item>);
}

const mounted = new WeakMap();

/**
 * opts: { scene, mode: "edit" | "view", theme: "light" | "dark", zen, grid,
 *         libraryItems, langCode, canvasActions, debounce (ms, default 400),
 *         onChange(json, { elements, appState, files }), onSelection(ids),
 *         initialViewport: { scrollX, scrollY, zoom } (otherwise fit on load),
 *         onStateChange({ elements, appState, files }) (unfiltered observation),
 *         onLibraryChange(items),
 *         onLinkOpen(link, { element, event, ctrl }): called when an element's link is
 *               opened; return true to stop the browser opening it. scratchy://
 *               links (links between boards) never open a browser window,
 *         extras: true or { stickers: URL of the sticker libraries, download(name, blob, info),
 *                 fileName() } for the scratchy sidebar,
 *         menu: [{ label, onSelect(ctrl), shortcut } | { separator: true }]: items at
 *               the top of the main menu (canvasActions.loadScene = false hides Open),
 *         name: the drawing's name, used by Excalidraw's own export dialogs }.
 * Methods that change the scene wait for the editor to be ready, so they can
 * be called straight away.
 */
export function mount(el, opts = {}) {
  opts = { ...opts };
  mounted.get(el)?.destroy();
  let api = null;
  let resolveReady;
  const ready = new Promise((resolve) => { resolveReady = resolve; });
  const listeners = new Set(opts.onChange ? [opts.onChange] : []);
  let lastVersion = -1;

  const report = debounce((elements, appState, files) => {
    if (listeners.size) {
      const json = serializeAsJSON(elements, appState, files, "local");
      for (const fn of listeners) fn(json, { elements, appState, files });
    }
    opts.onSelection?.(Object.keys(appState.selectedElementIds || {}));
  }, opts.debounce ?? 400);

  // Drawing edits to a diagram are written back to its code once the user
  // pauses, never in the middle of a drag or while text is being typed.
  const syncDiagrams = debounce(() => {
    if (!api || opts.diagramSync === false) return;
    const s = api.getAppState();
    if (s.editingTextElement || s.newElement || s.selectedElementsAreBeingDragged || s.resizingElement || s.isResizing)
      return syncDiagrams();
    const next = syncDrawing(api.getSceneElementsIncludingDeleted());
    if (next) api.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.EVENTUALLY });
  }, 400);

  const onChange = (elements, appState, files) => {
    opts.onStateChange?.({ elements, appState, files });
    const v = getSceneVersion(elements);
    if (v === lastVersion) return;
    lastVersion = v;
    report(elements, appState, files);
    if (elements.some(diagramTag)) syncDiagrams();
  };

  const when = (fn) => async (...args) => { await ready; return fn(...args); };
  const addFiles = (s) => { if (s.files && Object.keys(s.files).length) api.addFiles(Object.values(s.files)); };

  const ctrl = {
    el,
    ready,
    get api() { return api; },
    /** { elements, appState, files } as the editor has them now. */
    getSceneData() {
      if (!api) return null;
      return { elements: api.getSceneElements(), appState: api.getAppState(), files: api.getFiles() };
    },
    /** The scene as .excalidraw JSON text. */
    getScene() {
      const d = ctrl.getSceneData();
      return d && serializeAsJSON(d.elements, d.appState, d.files, "local");
    },
    /** Replaces the drawing (keepAppState keeps background, zoom and so on). */
    setScene: when((scene, { keepAppState = false } = {}) => {
      const s = parseScene(scene);
      addFiles(s);
      api.updateScene({
        elements: s.elements,
        appState: keepAppState ? undefined : { viewBackgroundColor: s.appState.viewBackgroundColor },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      api.scrollToContent(undefined, { fitToContent: true });
    }),
    /** Adds elements; placement "right" puts them beside the drawing. Returns the new elements. */
    add: when((scene, { placement } = {}) => {
      const s = parseScene(scene);
      addFiles(s);
      const existing = api.getSceneElements();
      const els = placement === "right" ? placeRight(existing, s.elements) : s.elements;
      api.updateScene({ elements: [...existing, ...els], captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      api.scrollToContent(els, { fitToContent: false, animate: true });
      return els;
    }),
    /** Swaps a generated chart for a new version, keeping everything drawn by hand. */
    replaceChart: when((scene, chart) => {
      const s = parseScene(scene);
      addFiles(s);
      const { elements, hadOld } = swapChart(api.getSceneElements(), s.elements, chart);
      api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      if (!hadOld) api.scrollToContent(undefined, { fitToContent: true });
    }),
    scrollTo: when(() => api.scrollToContent(undefined, { fitToContent: true, animate: true })),
    set: when(({ theme, viewMode, zen, grid, background, name } = {}) => {
      const appState = {};
      if (theme) appState.theme = theme;
      if (viewMode !== undefined) appState.viewModeEnabled = viewMode;
      if (zen !== undefined) appState.zenModeEnabled = zen;
      if (grid !== undefined) appState.gridModeEnabled = grid;
      if (background) appState.viewBackgroundColor = background;
      api.updateScene({ appState });
      if (name !== undefined) {
        opts.name = name;
        root.render(<Editor opts={opts} ctrl={ctrl} onApi={onApi} onChange={onChange} />);
      }
    }),
    reset: when(() => api.resetScene()),
    /** See exportScene() for opts. */
    export: when((o = {}) => exportScene(ctrl.getSceneData(), o)),
    /**
     * Converts Mermaid text and adds it beside the drawing. Throws if Mermaid
     * can't read it. Flowcharts stay linked to their code both ways; other
     * types redraw from their code.
     */
    mermaid: when(async (code, { fontSize = 20, placement = "right" } = {}) => {
      const s = await diagramFromMermaid(code, { fontSize });
      return ctrl.add({ elements: s.elements, files: s.files }, { placement });
    }),
    /** The diagrams in the drawing: [{ diagramId, type, source, error }]. */
    diagrams() {
      if (!api) return [];
      return [...diagramsIn(api.getSceneElements()).values()].map(({ diagramId, type, source, error }) => ({
        diagramId,
        type,
        source,
        error,
      }));
    },
    /** The diagram the selection belongs to, or null. */
    selectedDiagram() {
      if (!api) return null;
      const ids = new Set(Object.keys(api.getAppState().selectedElementIds || {}));
      const els = api.getSceneElements();
      const hit = els.find((e) => ids.has(e.id) && diagramTag(e))
        || els.find((e) => ids.has(e.id) && e.containerId && diagramTag(els.find((c) => c.id === e.containerId)));
      const id = diagramTag(hit)?.diagramId || diagramTag(els.find((c) => c.id === hit?.containerId))?.diagramId;
      return id ? ctrl.diagrams().find((d) => d.diagramId === id) || null : null;
    },
    /** Redraws diagram `id` from new code, keeping what was moved by hand. Throws if Mermaid can't read it. */
    updateDiagram: when(async (id, code, { fontSize = 20 } = {}) => {
      syncDiagrams.cancel?.();
      const r = await codeToCanvas(api.getSceneElementsIncludingDeleted(), id, code, { fontSize });
      if (r.files && Object.keys(r.files).length) api.addFiles(Object.values(r.files));
      api.updateScene({ elements: r.elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
      return r;
    }),
    /** Typesets TeX and adds it as an equation image. Throws on a TeX error. */
    math: when(async (tex, { display = true, fontSize = 28, color, placement = "right" } = {}) => {
      const s = await mathToScene(tex, { display, fontSize, color });
      return ctrl.add({ elements: s.elements, files: s.files }, { placement });
    }),
    /** Re-typesets the equation image `id` in place, keeping its position and scale. */
    updateMath: when(async (id, tex, { display, fontSize, color } = {}) => {
      const old = api.getSceneElements().find((e) => e.id === id);
      const prev = mathOf(old);
      if (!old || !prev) throw new Error("Select an equation first.");
      const s = await mathToScene(tex, {
        display: display ?? prev.display,
        fontSize: fontSize ?? prev.fontSize ?? 28,
        color: color ?? prev.color,
      });
      const made = s.elements[0];
      const k = prev.width ? old.width / prev.width : 1;
      addFiles(s);
      const next = {
        ...old,
        fileId: made.fileId,
        width: made.width * k,
        height: made.height * k,
        customData: { ...old.customData, scratchy: { ...old.customData?.scratchy, math: made.customData.scratchy.math } },
        version: old.version + 1,
        versionNonce: Math.floor(Math.random() * 2 ** 31),
        updated: Date.now(),
      };
      api.updateScene({
        elements: api.getSceneElements().map((e) => (e.id === id ? next : e)),
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      return next;
    }),
    /** Scrolls to an element and selects it. Returns false if it is not in the drawing. */
    focusElement: when((id) => {
      const target = api.getSceneElements().find((e) => e.id === id);
      if (!target) return false;
      api.updateScene({ appState: { selectedElementIds: { [id]: true } } });
      api.scrollToContent([target], { fitToContent: false, animate: true });
      return true;
    }),
    /** Sets or clears (null) the link on element `id`. */
    setLink: when((id, link) => {
      let found = false;
      const elements = api.getSceneElements().map((e) => {
        if (e.id !== id) return e;
        found = true;
        return {
          ...e,
          link: link || null,
          version: e.version + 1,
          versionNonce: Math.floor(Math.random() * 2 ** 31),
          updated: Date.now(),
        };
      });
      if (!found) throw new Error("That element is no longer in the drawing.");
      api.updateScene({ elements, captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    }),
    /** Call after the editor's element moved or was resized while hidden. */
    refresh() { api?.refresh(); },
    onChange(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    destroy() {
      report.cancel();
      syncDiagrams.cancel();
      listeners.clear();
      root.unmount();
      mounted.delete(el);
      if (el.scratchy === ctrl) delete el.scratchy;
    },
  };

  let seen = false;
  const onApi = (a) => {
    if (seen) return;
    seen = true;
    api = a;
    // Let the editor finish its first render before anything changes the scene.
    setTimeout(() => resolveReady(ctrl), 50);
  };

  // The editor fills its element, which must be positioned; leave fixed/absolute alone.
  if (getComputedStyle(el).position === "static") el.style.position = "relative";
  const root = createRoot(el);
  root.render(<Editor opts={opts} ctrl={ctrl} onApi={onApi} onChange={onChange} />);
  mounted.set(el, ctrl);
  el.scratchy = ctrl;
  return ctrl;
}
