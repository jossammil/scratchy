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
  convertToExcalidrawElements,
} from "@excalidraw/excalidraw";
import { sceneData, placeRight, swapChart, debounce } from "./scene.js";
import { exportScene } from "./export.js";
import { diagramFromMermaid, codeToCanvas, newDiagramId, settleDiagram } from "./diagram/mermaid.js";
import { syncDrawing, TWO_WAY, STEPPED } from "./diagram/sync.js";
import { diagramsIn, diagramTag, withTag, routeArrow } from "./diagram/canvas.js";
import { placeStep, nodeAt, STEP_MIME } from "./diagram/steps.js";
import { StepHandles } from "./diagram/handles.jsx";
import { templateById, tableSkeleton, selectionForTemplate, templateItem, savedTemplates, instantiate } from "./diagram/templates.js";
import { mathToScene, mathOf } from "./math.js";
import { ExtrasSidebar, ExtrasTrigger } from "../extras/sidebar.jsx";

const randomId = () => (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^\w]/g, "").slice(0, 20);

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
    <div
      className="scratchy-editor"
      style={{ height: "100%", width: "100%", position: "relative" }}
      onDragOverCapture={(e) => {
        if (e.dataTransfer?.types?.includes(STEP_MIME)) {
          e.preventDefault();
          e.stopPropagation();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDropCapture={(e) => {
        const kind = e.dataTransfer?.getData(STEP_MIME);
        if (!kind) return;
        e.preventDefault();
        e.stopPropagation();
        ctrl.dropStep(kind, e.clientX, e.clientY);
      }}
    >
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
      {opts.mode !== "view" && opts.diagramSync !== false && opts.stepHandles !== false ? <StepHandles ctrl={ctrl} /> : null}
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
  // Excalidraw reports the library on load and after every change; templates read it here.
  let library = Array.isArray(opts.libraryItems) ? opts.libraryItems : [];
  const libraryListeners = new Set();
  const hostLibraryChange = opts.onLibraryChange;
  opts.onLibraryChange = (items) => {
    library = items;
    for (const fn of libraryListeners) fn(items);
    return hostLibraryChange?.(items);
  };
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
    const all = api.getSceneElementsIncludingDeleted();
    let next = syncDrawing(all);
    if (!next) return;
    // Diagrams whose code changed are laid out again (see settleDiagram).
    const before = diagramsIn(all);
    for (const id of diagramsIn(next).keys()) next = settleDiagram(next, id, before.get(id)?.source);
    api.updateScene({ elements: next, captureUpdate: CaptureUpdateAction.EVENTUALLY });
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
  // Scrolls to elements at the current zoom. An open sidebar floats over the
  // right of the canvas, and things added from it were centred under it, so
  // centre them in the part it leaves uncovered.
  const reveal = (els) => {
    const box = el.querySelector(".excalidraw")?.getBoundingClientRect();
    const side = el.querySelector(".excalidraw .sidebar")?.getBoundingClientRect();
    const covered = box && side?.width && side.left > box.left ? Math.max(0, box.right - side.left) : 0;
    if (!covered) return api.scrollToContent(els, { fitToContent: false, animate: true });
    const zoom = api.getAppState().zoom.value;
    api.scrollToContent(els, {
      fitToContent: true, minZoom: zoom, maxZoom: zoom, canvasOffsets: { right: covered }, animate: true,
    });
  };
  // The flowchart new palette steps join: the selected one, else the only one.
  const targetDiagram = () => {
    const d = ctrl.selectedDiagram();
    if (d && STEPPED.has(d.type)) return d.diagramId;
    // A mind map only takes new topics when it is selected.
    const all = ctrl.diagrams().filter((x) => x.type === "flowchart");
    return all.length === 1 ? all[0].diagramId : undefined;
  };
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
      reveal(els);
      return els;
    }),
    /**
     * Adds a flowchart step: after `fromId` (on `side`, or the way the
     * diagram flows) joined by an arrow, or at `at: { x, y }` in diagram
     * `diagramId` (a new flowchart if none). `kind` is a palette kind
     * ("process", "decision", …). The code follows by the usual sync.
     * Returns { diagramId, key, elementId }.
     */
    addStep: when((options = {}) => {
      const all = api.getSceneElementsIncludingDeleted();
      const plan = placeStep(all, { ...options, newDiagramId });
      const [shape, text] = convertToExcalidrawElements(
        [
          {
            type: plan.kind.type,
            ...plan.frame,
            ...plan.style,
            roundness: plan.kind.round ? { type: 3 } : plan.kind.type === "diamond" ? { type: 2 } : null,
            groupIds: plan.groupIds,
            frameId: plan.frameId,
            // A mind map topic's outline may be transparent; its text never is. A choice has no text.
            ...(plan.label ? { label: { text: plan.label, fontSize: 20, ...(plan.tag.type === "mindmap" ? { strokeColor: "#1e1e1e" } : {}) } } : {}),
          },
        ],
        { regenerateIds: true },
      );
      const { shape: _s, elementType: _t, ...labelTag } = plan.tag;
      const node = withTag(shape, plan.tag);
      const added = text ? [node, withTag(text, { ...labelTag, role: "label" })] : [node];
      let from = null;
      if (plan.fromId) {
        from = all.find((e) => e.id === plan.fromId);
        const [arrow] = convertToExcalidrawElements(
          [{ type: "arrow", x: 0, y: 0, strokeColor: from.strokeColor, strokeWidth: 2, endArrowhead: "arrow", groupIds: plan.groupIds, frameId: plan.frameId }],
          { regenerateIds: true },
        );
        const routed = routeArrow(arrow, from, node);
        added.push(routed);
        node.boundElements = [...(node.boundElements || []), { id: routed.id, type: "arrow" }];
        from = {
          ...from,
          boundElements: [...(from.boundElements || []), { id: routed.id, type: "arrow" }],
          version: from.version + 1,
          versionNonce: Math.floor(Math.random() * 2 ** 31),
        };
      }
      api.updateScene({
        elements: [...all.map((e) => (from && e.id === from.id ? from : e)), ...added],
        appState: { selectedElementIds: { [node.id]: true }, selectedGroupIds: {} },
        captureUpdate: CaptureUpdateAction.IMMEDIATELY,
      });
      return { diagramId: plan.diagramId, key: plan.key, elementId: node.id };
    }),
    /** Adds a palette step where it was dropped (client coordinates): after the step it lands on, or as a new step. */
    dropStep: when((kind, clientX, clientY) => {
      const s = api.getAppState(),
        z = s.zoom.value;
      const x = (clientX - s.offsetLeft) / z - s.scrollX,
        y = (clientY - s.offsetTop) / z - s.scrollY;
      const on = nodeAt(api.getSceneElements(), x, y);
      if (on && STEPPED.has(diagramTag(on).type)) return ctrl.addStep({ fromId: on.id, kind });
      return ctrl.addStep({ kind, at: { x, y }, diagramId: targetDiagram() });
    }),
    /** Adds a palette step: after the selected step, or in the middle of the view. */
    paletteStep: when((kind) => {
      const s = api.getAppState(),
        z = s.zoom.value;
      const ids = Object.keys(s.selectedElementIds || {});
      const sel = ids.length === 1 && api.getSceneElements().find((e) => e.id === ids[0]);
      if (diagramTag(sel)?.role === "node" && STEPPED.has(diagramTag(sel).type)) return ctrl.addStep({ fromId: sel.id, kind });
      return ctrl.addStep({
        kind,
        at: { x: s.width / 2 / z - s.scrollX, y: s.height / 2 / z - s.scrollY },
        diagramId: targetDiagram(),
      });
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
    /**
     * Adds a built-in template (process, cycle, swimlanes, decision, timeline,
     * org, mindmap, table) beside the drawing. Returns the new elements.
     */
    template: when(async (id, { fontSize = 20, placement = "right" } = {}) => {
      const t = templateById(id);
      if (!t) throw new Error(`There is no template called “${id}”.`);
      if (t.mermaid) return ctrl.mermaid(t.mermaid, { fontSize, placement });
      const elements = convertToExcalidrawElements(tableSkeleton(t.table, { groupId: randomId() }), { regenerateIds: true });
      return ctrl.add({ elements }, { placement });
    }),
    /** Saves the selection to the library as a template called `name`. Returns the library item. */
    saveTemplate: when(async (name) => {
      const picked = selectionForTemplate(api.getSceneElements(), Object.keys(api.getAppState().selectedElementIds || {}));
      const item = templateItem(structuredClone(picked), name, { id: randomId() });
      await api.updateLibrary({ libraryItems: [item], merge: true, openLibraryMenu: false });
      return item;
    }),
    /** Templates saved from selections: library items, newest first. */
    savedTemplates() { return savedTemplates(library); },
    /** Adds a copy of saved template `id` beside the drawing. Returns the new elements. */
    insertTemplate: when((id, { placement = "right" } = {}) => {
      const item = savedTemplates(library).find((i) => i.id === id);
      if (!item) throw new Error("That template is no longer in the library.");
      return ctrl.add({ elements: instantiate(item.elements, { newId: randomId, newDiagramId }) }, { placement });
    }),
    /** Removes saved template `id` from the library. */
    removeTemplate: when(async (id) => {
      await api.updateLibrary({ libraryItems: library.filter((i) => i.id !== id), merge: false });
    }),
    /** Calls fn(items) when the library changes; returns a function that stops it. */
    onLibraryChange(fn) { libraryListeners.add(fn); return () => libraryListeners.delete(fn); },
    /** The diagrams in the drawing: [{ diagramId, type, source, error }]. */
    diagrams() {
      if (!api) return [];
      return [...diagramsIn(api.getSceneElements()).values()].map(({ diagramId, type, source, error, elements }) => ({
        diagramId,
        type,
        source,
        error,
        // Diagrams Mermaid could only draw one way have no nodes to read back.
        twoWay: TWO_WAY.has(type) && elements.some((e) => diagramTag(e)?.role === "node"),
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
      reveal([target]);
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
