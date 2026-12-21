// The scratchy sidebar: stickers, people, style presets, Mermaid, equations
// and exports (animated SVG, Obsidian), inside Excalidraw's own Sidebar.
import React, { useEffect, useRef, useState } from "react";
import { Sidebar, CaptureUpdateAction, exportToSvg, restoreElements } from "@excalidraw/excalidraw";
import { presets, restyleElements } from "./restyle.js";
import { STEP_KINDS, STEP_MIME } from "../core/diagram/steps.js";
import { TEMPLATES } from "../core/diagram/templates.js";
import { animateSvg } from "./animate.js";
import { terms, tier } from "../core/search.js";
import { toObsidian } from "./obsidian.js";
import {
  stickerIndex,
  stickerLibrary,
  stickerLibraryItems,
  stickerItemScene,
  peepOptions,
  peepSvg,
  svgImageScene,
} from "./assets.js";
import { mathToSvg, mathOf, svgDataURL } from "../core/math.js";

export const SIDEBAR = "scratchy";

const CSS = `
.exr-pane{padding:.25rem .75rem 1rem;display:flex;flex-direction:column;gap:.6rem;overflow:auto;font-size:.875rem;color:var(--text-primary-color)}
.exr-pane h4{margin:.5rem 0 0;font-size:.8rem;text-transform:uppercase;letter-spacing:.04em;color:var(--color-gray-60,#868e96)}
.exr-row{display:flex;gap:.4rem;align-items:center;flex-wrap:wrap}
.exr-pane button{font:inherit;padding:.35rem .6rem;border-radius:.5rem;border:1px solid var(--default-border-color,#ced4da);background:var(--island-bg-color,#fff);color:inherit;cursor:pointer}
.exr-pane button:hover{background:var(--button-hover-bg,#f1f0ff)}
.exr-pane button.exr-primary{background:var(--color-primary,#6965db);color:#fff;border-color:transparent}
.exr-pane select,.exr-pane input[type=text],.exr-pane input[type=number],.exr-pane textarea{font:inherit;padding:.3rem .4rem;border-radius:.4rem;border:1px solid var(--default-border-color,#ced4da);background:var(--input-bg-color,#fff);color:inherit;min-width:0}
.exr-pane textarea{width:100%;min-height:8rem;font-family:var(--ui-font-mono,monospace);font-size:.8rem;box-sizing:border-box}
.exr-list{display:flex;flex-direction:column;gap:.35rem}
.exr-item{display:flex;justify-content:space-between;gap:.5rem;align-items:center}
.exr-pack-link{cursor:pointer;text-decoration:underline dotted;text-underline-offset:2px}
.exr-pack-link:hover{color:var(--color-primary,#6965db)}
.exr-item small{display:block;color:var(--color-gray-60,#868e96)}
.exr-msg{font-size:.8rem;color:var(--color-gray-60,#868e96)}
.exr-msg.exr-err{color:var(--color-danger,#e03131)}
.exr-presets{display:grid;grid-template-columns:1fr 1fr;gap:.4rem}
.exr-sticker-search{width:100%;box-sizing:border-box}
.exr-sticker-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:.4rem}
.exr-sticker-tile{display:flex;flex-direction:column;align-items:center;gap:.25rem;padding:.35rem !important;text-align:center}
.exr-sticker-preview{width:100%;height:52px;display:flex;align-items:center;justify-content:center;overflow:hidden}
.exr-sticker-preview svg{max-width:100%;max-height:100%;width:auto;height:auto}
.exr-sticker-name{font-size:.7rem;line-height:1.15;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.exr-math-preview{min-height:3rem;display:flex;align-items:center;justify-content:center;padding:.5rem;border:1px dashed var(--default-border-color,#ced4da);border-radius:.5rem;background:#fff;overflow:auto}
.exr-math-preview img{max-width:100%;height:auto}
.exr-steps{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:.3rem}
.exr-pane button.exr-step{display:flex;flex-direction:column;align-items:center;gap:.15rem;padding:.3rem .1rem;font-size:.68rem;line-height:1.1;cursor:grab}
.exr-step svg{width:34px;height:22px;fill:none;stroke:currentColor;stroke-width:1.6}
.exr-templates{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:.4rem}
.exr-pane button.exr-template{display:flex;flex-direction:column;align-items:stretch;gap:.2rem;padding:.4rem;text-align:left;line-height:1.2}
.exr-template svg{width:100%;height:42px;fill:none;stroke:currentColor;stroke-width:1.5;stroke-linejoin:round}
.exr-template strong{font-size:.78rem}
.exr-template small{font-size:.68rem;color:var(--color-gray-60,#868e96)}
.exr-saved{position:relative}
.exr-saved .exr-template{width:100%}
.exr-saved-preview{height:52px;display:flex;align-items:center;justify-content:center;overflow:hidden;background:#fff;border-radius:.3rem}
.exr-saved-preview img{max-width:100%;max-height:100%}
.exr-pane button.exr-remove{position:absolute;top:.25rem;right:.25rem;padding:0 .35rem;line-height:1.3;font-size:.8rem;border-radius:.4rem;background:var(--island-bg-color,#fff)}
.exr-sidebar .sidebar-triggers{display:flex;flex-wrap:wrap;gap:.25rem;flex:1}
.exr-sidebar .sidebar-tab-trigger{font-size:.8rem;height:auto;padding:.3rem .55rem;width:auto}
.exr-trigger-slot{display:contents}
.excalidraw--mobile .exr-trigger-slot{display:block;position:absolute;z-index:1;top:calc(5rem - var(--editor-container-padding));right:calc(var(--editor-container-padding) * -1)}
.excalidraw--mobile .exr-trigger-slot .sidebar-trigger{width:2.25rem;height:2.25rem;padding:0;box-shadow:none;border:1px solid var(--sidebar-border-color);border-right:0;border-radius:var(--border-radius-lg) 0 0 var(--border-radius-lg);background-color:var(--island-bg-color)}
.excalidraw--mobile .exr-trigger-slot .sidebar-trigger.active{background-color:var(--color-surface-primary-container)}
.excalidraw--mobile .exr-trigger-slot ~ .mobile-misc-tools-container{top:calc(5rem - var(--editor-container-padding) + 2.75rem)}
`;
let styled = false;
function injectCss() {
  if (styled || typeof document === "undefined") return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = CSS;
  document.head.append(s);
}

export function defaultDownload(name, blob) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

const selectedIds = (api) => {
  const ids = new Set(Object.keys(api.getAppState().selectedElementIds || {}));
  if (!ids.size) return null;
  for (const e of api.getSceneElements()) if (e.containerId && ids.has(e.containerId)) ids.add(e.id);
  return ids;
};

function StickerTile({ item, onInsert }) {
  const [svgHtml, setSvgHtml] = useState("");
  useEffect(() => {
    let cancelled = false;
    exportToSvg({
      elements: item.elements,
      appState: { exportBackground: false, viewBackgroundColor: "transparent" },
      files: {},
      exportPadding: 4,
    })
      .then((svg) => {
        if (!cancelled) setSvgHtml(svg.outerHTML);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [item]);
  return (
    <button
      type="button"
      className="exr-sticker-tile"
      title={`Insert ${item.name} (${item.libTitle})`}
      onClick={() => onInsert(item)}
    >
      <span
        className="exr-sticker-preview"
        dangerouslySetInnerHTML={{ __html: svgHtml }}
      />
      <span className="exr-sticker-name">{item.name}</span>
    </button>
  );
}

// How well a sticker pack's title and description match search words (see core/search.js).
const packTier = (words, lib, author = false) =>
  tier(words, lib.title, `${lib.library} ${lib.description || ""}${author ? ` ${lib.author || ""}` : ""}`);

function Stickers({ ctrl, base }) {
  const [libs, setLibs] = useState(null);
  const [query, setQuery] = useState("");
  const [activeLib, setActiveLib] = useState("");
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => { stickerIndex(base).then(setLibs, (e) => setMsg(e.message)); }, [base]);

  useEffect(() => {
    if (!libs) return;
    // Shared ranked matching (core/search.js): exact and prefix matches first, then typos.
    const words = terms(query);
    if (!words.length && !activeLib) {
      setItems([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const targetLibs = activeLib
      ? libs.filter((l) => l.library === activeLib)
      : libs.filter((l) => packTier(words, l) >= 0 || (l.items || []).some((it) => tier(words, it.name) >= 0));
    Promise.all(
      targetLibs.slice(0, 6).map(async (lib) => {
        const loaded = await stickerLibraryItems(base, lib.file);
        const pack = words.length ? packTier(words, lib) : 0;
        // A sticker shown because its pack matched ranks just below the pack's own match.
        return loaded
          .map((it) => {
            const own = tier(words, it.name);
            return { ...it, library: lib.library, libTitle: lib.title, tier: own >= 0 ? own : pack >= 0 ? pack + 0.5 : -1 };
          })
          .filter((it) => it.tier >= 0);
      }),
    )
      .then((groups) => {
        if (!cancelled) {
          const flat = groups.flat().map((it, i) => ({ it, i }));
          setItems(flat.sort((a, b) => a.it.tier - b.it.tier || a.i - b.i).map((x) => x.it).slice(0, 36));
          setLoading(false);
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setMsg(e.message);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [libs, base, query, activeLib]);

  const addPack = async (lib) => {
    try {
      await ctrl.api.updateLibrary({ libraryItems: stickerLibrary(base, lib.file), merge: true, openLibraryMenu: true });
    } catch (e) { setMsg(e.message); }
  };
  const insertOne = async (item) => {
    try {
      await ctrl.add(stickerItemScene(item.elements), { placement: "right" });
      setMsg(`Inserted ${item.name}.`);
    } catch (e) { setMsg(e.message); }
  };
  const words = terms(query);
  const filteredLibs = (libs || []).filter(
    (lib) => !words.length || packTier(words, lib, true) >= 0 || (lib.items || []).some((it) => tier(words, it.name) >= 0),
  );

  return (
    <div className="exr-pane">
      <input
        type="text"
        className="exr-sticker-search"
        aria-label="Search stickers"
        placeholder="Search stickers (e.g. heart, star, R, chart)…"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {activeLib ? (
        <div className="exr-row">
          <button type="button" onClick={() => setActiveLib("")}>← All packs</button>
          <span className="exr-msg">{libs?.find((l) => l.library === activeLib)?.title}</span>
        </div>
      ) : null}
      {loading && <div className="exr-msg">Loading stickers…</div>}
      {items.length > 0 && (
        <div className="exr-sticker-grid">
          {items.map((it) => (
            <StickerTile key={`${it.library}-${it.index}`} item={it} onInsert={insertOne} />
          ))}
        </div>
      )}
      {!activeLib && (
        <>
          <div className="exr-msg">
            {query.trim()
              ? "Click a sticker above to insert it, or browse a pack:"
              : "Search above, browse a pack, or add a whole library to Excalidraw's Library."}
          </div>
          <div className="exr-list">
            {filteredLibs.map((lib) => (
              <div className="exr-item" key={lib.library}>
                <span
                  role="button"
                  tabIndex={0}
                  className="exr-pack-link"
                  title={`Browse stickers in ${lib.title}`}
                  onClick={() => setActiveLib(lib.library)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setActiveLib(lib.library);
                    }
                  }}
                >
                  {lib.title}<small>{lib.author}</small>
                </span>
                <button type="button" onClick={() => addPack(lib)}>Add</button>
              </div>
            ))}
          </div>
        </>
      )}
      {msg && <div className={`exr-msg${msg.startsWith("Inserted") ? "" : " exr-err"}`}>{msg}</div>}
    </div>
  );
}

function People({ ctrl }) {
  const [opts, setOpts] = useState(null);
  const [seed, setSeed] = useState("Ada");
  const [face, setFace] = useState("");
  const [head, setHead] = useState("");
  const [clothing, setClothing] = useState("#a5d8ff");
  const [msg, setMsg] = useState("");
  useEffect(() => { peepOptions().then(setOpts, (e) => setMsg(e.message)); }, []);
  const add = async () => {
    try {
      const o = { seed, size: 160, clothingColor: [clothing.replace("#", "")] };
      if (face) o.face = [face];
      if (head) o.head = [head];
      const svg = await peepSvg(o);
      await ctrl.add(svgImageScene(svg, { width: 160, height: 160 }), { placement: "right" });
      setMsg("");
    } catch (e) { setMsg(e.message); }
  };
  const pick = (label, value, set, choices) => (
    <label className="exr-row">{label}
      <select value={value} onChange={(e) => set(e.target.value)}>
        <option value="">any</option>
        {(choices || []).map((c) => <option key={c} value={c}>{c}</option>)}
      </select>
    </label>
  );
  return (
    <div className="exr-pane">
      <div className="exr-msg">Hand-drawn people in Pablo Stanley's Open Peeps style. Each name is a different person.</div>
      <label className="exr-row">Name <input type="text" value={seed} onChange={(e) => setSeed(e.target.value)} />
        <button onClick={() => setSeed(Math.random().toString(36).slice(2, 7))} title="Someone new">↻</button></label>
      {pick("Face", face, setFace, opts?.face)}
      {pick("Head", head, setHead, opts?.head)}
      <label className="exr-row">Clothing <input type="color" value={clothing} onChange={(e) => setClothing(e.target.value)} /></label>
      <div className="exr-row"><button className="exr-primary" onClick={add}>Add person</button></div>
      {msg && <div className="exr-msg exr-err">{msg}</div>}
    </div>
  );
}

function Style({ ctrl }) {
  const [msg, setMsg] = useState("");
  const apply = (name) => {
    const api = ctrl.api;
    const ids = selectedIds(api);
    const r = restyleElements(api.getSceneElements(), name, ids);
    const elements = r.textChanged ? restoreElements(r.elements, null, { refreshDimensions: true }) : r.elements;
    api.updateScene({ elements, appState: ids ? undefined : { viewBackgroundColor: r.background },
                      captureUpdate: CaptureUpdateAction.IMMEDIATELY });
    setMsg(`${name} applied to ${ids ? "the selection" : "the whole drawing"}.`);
  };
  return (
    <div className="exr-pane">
      <div className="exr-msg">The presets of the R package. They apply to the selection, or to everything when nothing is selected.</div>
      <div className="exr-presets">
        {Object.keys(presets).map((n) => <button key={n} onClick={() => apply(n)}>{n}</button>)}
      </div>
      {msg && <div className="exr-msg">{msg}</div>}
    </div>
  );
}

// Small outlines of each flowchart shape, drawn in a 34 × 22 box.
const STEP_ICONS = {
  process: <rect x="3" y="3" width="28" height="16" />,
  decision: <path d="M17 2 32 11 17 20 2 11Z" />,
  terminal: <rect x="3" y="3" width="28" height="16" rx="8" />,
  data: <path d="M8 3h24l-6 16H2Z" />,
  database: <path d="M5 6c0-4 24-4 24 0v10c0 4-24 4-24 0ZM5 6c0 4 24 4 24 0" />,
  subroutine: <path d="M3 3h28v16H3ZM7 3v16M27 3v16" />,
  connector: <circle cx="17" cy="11" r="8" />,
};

function StepPalette({ ctrl }) {
  return (
    <>
      <h4>Flowchart shapes</h4>
      <div className="exr-steps" role="group" aria-label="Flowchart shapes">
        {STEP_KINDS.map((k) => (
          <button
            key={k.kind}
            type="button"
            className="exr-step"
            draggable
            title={`${k.name}: click to add after the selected step, or drag onto the canvas`}
            onDragStart={(e) => {
              e.dataTransfer.setData(STEP_MIME, k.kind);
              e.dataTransfer.effectAllowed = "copy";
            }}
            onClick={() => ctrl.paletteStep(k.kind)}
          >
            <svg viewBox="0 0 34 22" aria-hidden="true">{STEP_ICONS[k.kind]}</svg>
            {k.name}
          </button>
        ))}
      </div>
    </>
  );
}

function Mermaid({ ctrl }) {
  const [code, setCode] = useState("flowchart LR\n  Data --> Sketch --> Share");
  const [target, setTarget] = useState(null);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  // Typed but not yet drawn; while set, canvas edits don't overwrite the text.
  const dirty = useRef(false);
  const shown = useRef(null);
  // Follow the selection, and the code the drawing writes back.
  useEffect(() => {
    const api = ctrl.api;
    if (!api?.onChange) return undefined;
    let last = null;
    const check = () => {
      const d = ctrl.selectedDiagram();
      if (!d) {
        if (last) setTarget(null);
        last = null;
        return;
      }
      if (d.diagramId !== last || (!dirty.current && d.source !== shown.current)) {
        if (d.diagramId !== last) dirty.current = false;
        last = d.diagramId;
        shown.current = d.source;
        setTarget(d);
        setCode(d.source);
        setMsg("");
      }
      setError(d.error || null);
    };
    check();
    return api.onChange(check);
  }, [ctrl]);
  // Typing into a selected diagram's code redraws it after a short pause.
  useEffect(() => {
    if (!target || !dirty.current) return undefined;
    const t = setTimeout(async () => {
      try {
        await ctrl.updateDiagram(target.diagramId, code);
        shown.current = code;
        dirty.current = false;
        setError(null);
      } catch (e) {
        setError(`Mermaid could not read that: ${e.message}`);
      }
    }, 700);
    return () => clearTimeout(t);
  }, [code, target]);
  const add = async () => {
    setBusy(true);
    try {
      const els = await ctrl.mermaid(code);
      setMsg(`Added ${els.length} elements.`);
      setError(null);
    } catch (e) {
      setError(`Mermaid could not read that: ${e.message}`);
    } finally {
      setBusy(false);
    }
  };
  const twoWay = Boolean(target?.twoWay);
  return (
    <div className="exr-pane">
      <div className="exr-msg">
        {target
          ? twoWay
            ? target.type === "mindmap"
              ? "Editing the selected mind map. Changes to the code redraw it. On the canvas, edit a topic's text, drag a topic past its siblings to reorder, connect a topic to a new parent to move it, add subtopics with the + buttons or by connecting a new shape, or delete topics (their subtopics move up): the code follows."
              : target.type === "class" || target.type === "er" || target.type === "state"
              ? `Editing the selected ${{ class: "class diagram", er: "data model", state: "state diagram" }[target.type]}. Changes to the code redraw it, keeping what you moved. On the canvas, edit a box's text (${{ class: "the name, then one member a line", er: "the name, then one attribute a line", state: "its description" }[target.type]}), change an arrow's ${target.type === "state" ? "label" : "ends or line style to change the relationship"}, add ${{ class: "classes", er: "entities", state: "states" }[target.type]} with the + buttons or by connecting a new shape, or delete parts: the code follows.`
              : target.type === "sequence"
              ? "Editing the selected sequence diagram. Changes to the code redraw it. On the canvas, drag a participant sideways or a message, note or block up or down to reorder, edit labels, draw an arrow between two lifelines to add a message, or delete parts: the code follows."
              : "Editing the selected flowchart. Changes to the code redraw it, keeping what you moved; moving, relabelling, connecting or deleting shapes on the canvas updates the code."
            : "Editing the selected diagram. Changes to the code redraw it; changes on the canvas are not written back for this diagram type."
          : "Click or drag a shape to start a flowchart, or write Mermaid code and add it. Flowcharts, sequence, class, ER and state diagrams and mind maps stay linked to their code both ways; select one to edit its code."}
      </div>
      <StepPalette ctrl={ctrl} />
      <h4>Code</h4>
      <textarea
        value={code}
        spellCheck={false}
        aria-label="Mermaid code"
        onChange={(e) => {
          dirty.current = true;
          setCode(e.target.value);
        }}
      />
      <div className="exr-row">
        <button className={target ? "" : "exr-primary"} disabled={busy} onClick={add}>
          {busy ? "Converting…" : target ? "Add as a new diagram" : "Add to drawing"}
        </button>
      </div>
      {error ? <div className="exr-msg exr-err" role="alert">{error}</div> : msg ? <div className="exr-msg">{msg}</div> : null}
    </div>
  );
}

// The one selected equation image, or null.
function selectedEquation(api) {
  const ids = Object.keys(api?.getAppState().selectedElementIds || {});
  if (ids.length !== 1) return null;
  const e = api.getSceneElements().find((x) => x.id === ids[0]);
  return mathOf(e) ? e : null;
}

function Equation({ ctrl }) {
  const [tex, setTex] = useState("e^{i\\pi} + 1 = 0");
  const [display, setDisplay] = useState(true);
  const [preview, setPreview] = useState(null);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState(null);
  // Follow the selection: selecting an equation loads its TeX for editing.
  useEffect(() => {
    const api = ctrl.api;
    if (!api?.onChange) return undefined;
    let last = null;
    const check = () => {
      const e = selectedEquation(api);
      const id = e?.id || null;
      if (id === last) return;
      last = id;
      setTarget(e);
      if (e) {
        const m = mathOf(e);
        setTex(m.tex);
        setDisplay(m.display !== false);
        setMsg("");
      }
    };
    check();
    return api.onChange(check);
  }, [ctrl]);
  // Live preview, shown as an <img> so nothing in the SVG can run or link.
  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      try {
        const r = await mathToSvg(tex, { display });
        if (live) setPreview({ src: svgDataURL(r.svg), error: null });
      } catch (e) {
        if (live) setPreview({ src: null, error: e.message });
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [tex, display]);
  const fromSource = target?.customData?.scratchy?.markdown;
  const run = async () => {
    setBusy(true);
    try {
      if (target && !fromSource) {
        await ctrl.updateMath(target.id, tex, { display });
        setMsg("Equation updated.");
      } else {
        await ctrl.math(tex, { display });
        setMsg("Equation added.");
      }
    } catch (e) {
      setMsg(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="exr-pane">
      <div className="exr-msg">
        Write TeX, as between $$ and $$. Select an equation on the canvas to edit it.
      </div>
      <textarea value={tex} spellCheck={false} aria-label="TeX" onChange={(e) => setTex(e.target.value)} />
      <label className="exr-row">
        <input type="checkbox" checked={display} onChange={(e) => setDisplay(e.target.checked)} /> Display style
      </label>
      <div className="exr-math-preview" aria-live="polite">
        {preview?.src ? <img src={preview.src} alt={tex} /> : <span className="exr-msg exr-err">{preview?.error || "…"}</span>}
      </div>
      {fromSource ? (
        <div className="exr-msg">This equation comes from the project's Markdown. Edit it in Source; Add makes a separate copy.</div>
      ) : null}
      <div className="exr-row">
        <button className="exr-primary" disabled={busy || !preview?.src} onClick={run}>
          {busy ? "Typesetting…" : target && !fromSource ? "Update equation" : "Add to drawing"}
        </button>
      </div>
      {msg && <div className={`exr-msg${/error|Select/i.test(msg) ? " exr-err" : ""}`}>{msg}</div>}
    </div>
  );
}

const TEMPLATE_ICONS = {
  process: (
    <>
      <rect x="2" y="15" width="18" height="12" /><rect x="31" y="15" width="18" height="12" /><rect x="60" y="15" width="18" height="12" />
      <path d="M20 21h11M49 21h11" />
    </>
  ),
  cycle: (
    <>
      <rect x="31" y="2" width="18" height="10" /><rect x="58" y="16" width="18" height="10" />
      <rect x="31" y="30" width="18" height="10" /><rect x="4" y="16" width="18" height="10" />
      <path d="M49 7q12 0 15 9M64 26q-3 9-15 9M31 35q-12 0-15-9M16 16q3-9 15-9" />
    </>
  ),
  swimlanes: (
    <>
      <rect x="2" y="2" width="76" height="19" /><rect x="2" y="21" width="76" height="19" />
      <path d="M14 2v38" /><rect x="22" y="6" width="16" height="10" /><rect x="56" y="25" width="16" height="10" />
      <path d="M38 11h10v19h8" />
    </>
  ),
  decision: (
    <>
      <path d="M40 2 50 9 40 16 30 9Z" /><path d="M30 9H14v14M50 9h16v14" />
      <rect x="5" y="23" width="18" height="10" rx="5" /><path d="M66 23 74 28 66 33 58 28Z" />
    </>
  ),
  timeline: (
    <>
      <path d="M4 21h72" />
      {[10, 30, 50, 70].map((x) => <circle key={x} cx={x} cy="21" r="4" />)}
      <path d="M10 11v6M30 25v6M50 11v6M70 25v6" />
    </>
  ),
  org: (
    <>
      <rect x="31" y="2" width="18" height="10" /><path d="M40 12v6M12 18h56M12 18v6M40 18v6M68 18v6" />
      <rect x="3" y="24" width="18" height="10" /><rect x="31" y="24" width="18" height="10" /><rect x="59" y="24" width="18" height="10" />
    </>
  ),
  mindmap: (
    <>
      <ellipse cx="40" cy="21" rx="11" ry="7" />
      <path d="M51 19l9-8M51 23l9 8M29 19l-9-8M29 23l-9 8" />
      <rect x="60" y="6" width="16" height="8" rx="4" /><rect x="60" y="28" width="16" height="8" rx="4" />
      <rect x="4" y="6" width="16" height="8" rx="4" /><rect x="4" y="28" width="16" height="8" rx="4" />
    </>
  ),
  class: (
    <>
      <rect x="28" y="2" width="24" height="15" /><path d="M28 8h24" />
      <rect x="4" y="27" width="24" height="13" /><rect x="52" y="27" width="24" height="13" />
      <path d="M40 17v5M16 27v-5h48v5M36 21l4-4 4 4" />
    </>
  ),
  er: (
    <>
      <rect x="2" y="12" width="24" height="18" /><path d="M2 18h24" />
      <rect x="54" y="12" width="24" height="18" /><path d="M54 18h24" />
      <path d="M26 21h28M31 17v8M47 21l7-5M47 21l7 5" />
    </>
  ),
  state: (
    <>
      <circle cx="6" cy="21" r="4" />
      <rect x="16" y="13" width="22" height="16" rx="6" /><rect x="50" y="13" width="22" height="16" rx="6" />
      <path d="M10 21h6M38 21h12M47 18l3 3-3 3" /><circle cx="76" cy="21" r="2.5" />
    </>
  ),
  table: (
    <>
      <rect x="6" y="3" width="68" height="36" /><path d="M6 12h68M6 21h68M6 30h68M29 3v36M52 3v36" />
    </>
  ),
};

// A saved template's preview, drawn once as an <img> so nothing in it can run.
function SavedPreview({ item }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let live = true;
    exportToSvg({ elements: restoreElements(item.elements, null), appState: { exportBackground: false }, files: null, exportPadding: 6 })
      .then((svg) => live && setSrc(svgDataURL(new XMLSerializer().serializeToString(svg))))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [item]);
  return <span className="exr-saved-preview">{src ? <img src={src} alt="" /> : null}</span>;
}

function Templates({ ctrl }) {
  const [saved, setSaved] = useState(() => ctrl.savedTemplates?.() || []);
  const [selected, setSelected] = useState(0);
  const [name, setName] = useState("");
  const [msg, setMsg] = useState(null);
  useEffect(() => ctrl.onLibraryChange?.(() => setSaved(ctrl.savedTemplates())), [ctrl]);
  useEffect(() => {
    const api = ctrl.api;
    if (!api?.onChange) return undefined;
    const check = () => setSelected(Object.keys(api.getAppState().selectedElementIds || {}).length);
    check();
    return api.onChange(check);
  }, [ctrl]);
  const go = (fn) => async () => {
    try {
      setMsg(await fn());
    } catch (e) {
      setMsg({ error: e.message });
    }
  };
  return (
    <div className="exr-pane">
      <div className="exr-msg">
        Click a template to add it. The diagrams are Mermaid code, so you can edit them on the canvas or as code in the Mermaid tab.
      </div>
      <div className="exr-templates" role="group" aria-label="Templates">
        {TEMPLATES.map((t) => (
          <button
            key={t.id}
            type="button"
            className="exr-template"
            title={`Add a ${t.name.toLowerCase()}`}
            onClick={go(async () => {
              await ctrl.template(t.id);
              return `Added the ${t.name.toLowerCase()} template.`;
            })}
          >
            <svg viewBox="0 0 80 42" aria-hidden="true">{TEMPLATE_ICONS[t.id]}</svg>
            <strong>{t.name}</strong>
            <small>{t.description}</small>
          </button>
        ))}
      </div>
      <h4>Your templates</h4>
      {saved.length ? (
        <div className="exr-templates" role="group" aria-label="Your templates">
          {saved.map((item) => (
            <div className="exr-saved" key={item.id}>
              <button
                type="button"
                className="exr-template"
                title={`Add “${item.name}”`}
                onClick={go(async () => {
                  await ctrl.insertTemplate(item.id);
                  return `Added “${item.name}”.`;
                })}
              >
                <SavedPreview item={item} />
                <strong>{item.name}</strong>
              </button>
              <button
                type="button"
                className="exr-remove"
                aria-label={`Remove the template “${item.name}”`}
                title="Remove from your templates"
                onClick={go(async () => {
                  await ctrl.removeTemplate(item.id);
                  return `Removed “${item.name}”.`;
                })}
              >
                ×
              </button>
            </div>
          ))}
        </div>
      ) : (
        <div className="exr-msg">Select shapes and save them here to reuse them. They are kept in the library.</div>
      )}
      <form
        className="exr-row"
        onSubmit={(e) => {
          e.preventDefault();
          go(async () => {
            const item = await ctrl.saveTemplate(name);
            setName("");
            return `Saved “${item.name}”.`;
          })();
        }}
      >
        <input type="text" value={name} placeholder="Template name" aria-label="Template name" onChange={(e) => setName(e.target.value)} />
        <button type="submit" disabled={!selected}>Save selection</button>
      </form>
      {msg?.error ? <div className="exr-msg exr-err" role="alert">{msg.error}</div> : msg ? <div className="exr-msg">{msg}</div> : null}
    </div>
  );
}

function Export({ ctrl, cfg }) {
  const [duration, setDuration] = useState(5);
  const [loop, setLoop] = useState(false);
  const [msg, setMsg] = useState("");
  const download = cfg.download || defaultDownload;
  const base = () => (cfg.fileName ? cfg.fileName() : "drawing");
  const go = (fn) => async () => { try { setMsg(""); await fn(); } catch (e) { setMsg(e.message); } };
  const animated = go(async () => {
    const d = ctrl.getSceneData();
    const svg = await exportToSvg({ elements: d.elements, appState: { ...d.appState, exportBackground: true }, files: d.files, exportPadding: 10 });
    const text = animateSvg(svg, { duration: Number(duration) || 5, loop });
    await download(`${base()}.svg`, new Blob([text], { type: "image/svg+xml" }), { kind: "animated-svg" });
  });
  return (
    <div className="exr-pane">
      <h4>Images</h4>
      <div className="exr-row">
        <button onClick={go(async () => download(`${base()}.png`, await ctrl.export({ type: "png", as: "blob" }), { kind: "png" }))}>PNG</button>
        <button onClick={go(async () => download(`${base()}.svg`, await ctrl.export({ type: "svg", as: "blob" }), { kind: "svg" }))}>SVG</button>
        <button title="An SVG that opens again as an editable drawing"
                onClick={go(async () => download(`${base()}.excalidraw.svg`, await ctrl.export({ type: "svg", as: "blob", embed: true }), { kind: "svg" }))}>Editable SVG</button>
      </div>
      <h4>A drawing that draws itself</h4>
      <label className="exr-row">Seconds <input type="number" min="1" max="60" value={duration} onChange={(e) => setDuration(e.target.value)} style={{ width: "4rem" }} /></label>
      <label className="exr-row"><input type="checkbox" checked={loop} onChange={(e) => setLoop(e.target.checked)} /> Loop</label>
      <div className="exr-row"><button className="exr-primary" onClick={animated}>Animated SVG</button></div>
      <h4>Files</h4>
      <div className="exr-row">
        <button onClick={go(() => download(`${base()}.excalidraw`, new Blob([ctrl.getScene()], { type: "application/json" }), { kind: "excalidraw" }))}>.excalidraw</button>
        <button title="For Obsidian's Excalidraw plugin"
                onClick={go(() => download(`${base()}.excalidraw.md`, new Blob([toObsidian(ctrl.getScene())], { type: "text/markdown" }), { kind: "obsidian" }))}>Obsidian .md</button>
      </div>
      {msg && <div className="exr-msg exr-err">{msg}</div>}
    </div>
  );
}

const icon = (
  <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M4 20c2-1 3.5-3.5 5-6.5S12 6 15 4c1.5-1 3.5-.5 4 1s-.5 3-2 4c-2.5 1.5-6 2-8.5 4.5" />
    <path d="M14 17.5l1.6 1.6 3.4-3.6" />
  </svg>
);

// On a phone (and a narrow pane) Excalidraw puts this beside its toolbar,
// which then no longer fits: the slot moves it to the top of the right rail.
export function ExtrasTrigger({ cfg = {} }) {
  injectCss();
  return (
    <div className="exr-trigger-slot">
      <Sidebar.Trigger name={SIDEBAR} tab={cfg.stickers ? "stickers" : "people"}
                       title="scratchy: stickers, people, styles, templates, Mermaid, equations, exports" icon={icon} />
    </div>
  );
}

/** cfg: { stickers: base URL of the sticker libraries (or false), download(name, blob, info), fileName() }. */
export function ExtrasSidebar({ ctrl, cfg = {} }) {
  injectCss();
  const tabs = [
    cfg.stickers !== false && cfg.stickers ? ["stickers", "Stickers"] : null,
    ["people", "People"], ["style", "Style"], ["templates", "Templates"], ["mermaid", "Mermaid"], ["math", "Equation"], ["export", "Export"],
  ].filter(Boolean);
  return (
    <Sidebar name={SIDEBAR} className="exr-sidebar">
      <Sidebar.Tabs className="exr-tabs">
        <Sidebar.Header>
          <Sidebar.TabTriggers>
            {tabs.map(([t, label]) => <Sidebar.TabTrigger key={t} tab={t}>{label}</Sidebar.TabTrigger>)}
          </Sidebar.TabTriggers>
        </Sidebar.Header>
        {cfg.stickers ? <Sidebar.Tab tab="stickers"><Stickers ctrl={ctrl} base={cfg.stickers} /></Sidebar.Tab> : null}
        <Sidebar.Tab tab="people"><People ctrl={ctrl} /></Sidebar.Tab>
        <Sidebar.Tab tab="style"><Style ctrl={ctrl} /></Sidebar.Tab>
        <Sidebar.Tab tab="templates"><Templates ctrl={ctrl} /></Sidebar.Tab>
        <Sidebar.Tab tab="mermaid"><Mermaid ctrl={ctrl} /></Sidebar.Tab>
        <Sidebar.Tab tab="math"><Equation ctrl={ctrl} /></Sidebar.Tab>
        <Sidebar.Tab tab="export"><Export ctrl={ctrl} cfg={cfg} /></Sidebar.Tab>
      </Sidebar.Tabs>
    </Sidebar>
  );
}
