// Mermaid code -> tagged Excalidraw elements. Flowchart shapes keep their node
// IDs as keys, so a later conversion can be merged into a drawing the user has
// rearranged; other diagram types are drawn one way (role "static").
import { convertToExcalidrawElements } from "@excalidraw/excalidraw";
import { decodeLabel, parseFlowchart, UnsupportedEdit } from "./flowchart.js";
import { withTag, mergeDiagram, diagramTag, diagramsIn } from "./canvas.js";
import { parseSequence } from "./sequence.js";
import { layoutSequence, mergeSequence } from "./sequence-layout.js";
import { parseMindmap } from "./mindmap.js";
import { layoutMindmap, mergeMindmap } from "./mindmap-layout.js";
import { parseClass, layoutClass } from "./class.js";
import { parseEr, layoutEr } from "./er.js";
import { parseState, layoutState } from "./state.js";
import { diagramType, RELAID } from "./sync.js";
import { arrange, layoutHint, rearrange } from "./arrange.js";

const newId = () =>
  (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^\w]/g, "").slice(0, 20);

export const newDiagramId = () => `dg_${newId().slice(0, 12)}`;

// Diagram types drawn with native shapes laid out from their code alone.
const NATIVE = {
  sequence: { parse: parseSequence, layout: layoutSequence, merge: mergeSequence, empty: (m) => !m.participants.length },
  mindmap: { parse: parseMindmap, layout: layoutMindmap, merge: mergeMindmap, empty: (m) => !m.nodes.length },
  // Boxes and links the user places: merged by key like flowchart steps, never laid out again.
  class: { parse: parseClass, layout: layoutClass, merge: mergeDiagram, empty: (m) => !m.nodes.length },
  er: { parse: parseEr, layout: layoutEr, merge: mergeDiagram, empty: (m) => !m.nodes.length },
  state: { parse: parseState, layout: layoutState, merge: mergeDiagram, empty: (m) => !m.nodes.length },
};
export const NATIVE_TYPES = new Set(Object.keys(NATIVE));

/**
 * Draws a sequence, mind map, class, ER or state diagram with native
 * shapes, laid out from its code alone. Throws UnsupportedEdit for code the reader doesn't know.
 * Doesn't check the code with Mermaid: diagramFromMermaid() does that.
 */
export function drawNative(type, code, { diagramId = newDiagramId(), fontSize = 20, rev = 0 } = {}) {
  const kind = NATIVE[type];
  const model = kind.parse(code);
  if (kind.empty(model)) throw new UnsupportedEdit("an empty diagram");
  const sizes = new Map();
  const measure = (text, fs) => {
    const k = `${fs}\u0001${text}`;
    if (!sizes.has(k)) {
      const [t] = convertToExcalidrawElements([{ type: "text", x: 0, y: 0, text, fontSize: fs }], { regenerateIds: true });
      sizes.set(k, { width: t.width, height: t.height });
    }
    return sizes.get(k);
  };
  const { skeleton, meta } = kind.layout(model, { measure, fontSize, newId });
  return convertToExcalidrawElements(skeleton, { regenerateIds: false }).map((e) => {
    e = normalizeLinear(e);
    let m = meta.get(e.id);
    if (!m && e.containerId) m = { key: meta.get(e.containerId)?.key ?? e.id, role: "label" };
    m ||= { key: e.id, role: "decor" };
    return withTag(e, { diagramId, syntax: "mermaid", type, ...m, source: code, rev, fontSize });
  });
}

export const drawSequence = (code, options) => drawNative("sequence", code, options);

// The converter nudges an arrow's ends by half a pixel; Excalidraw wants the first point at 0,0.
function normalizeLinear(e) {
  if (!e.points?.length || (e.points[0][0] === 0 && e.points[0][1] === 0)) return e;
  const [ox, oy] = e.points[0];
  const points = e.points.map(([x, y]) => [x - ox, y - oy]);
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  return { ...e, x: e.x + ox, y: e.y + oy, points, width: Math.max(...xs) - Math.min(...xs), height: Math.max(...ys) - Math.min(...ys) };
}

/**
 * After a change on the canvas rewrote diagram `diagramId`'s code (it was
 * `before`), lays the diagram out again where its type wants that: sequence
 * diagrams and mind maps always, so a dragged part settles into its new
 * place, and org charts (tree flowcharts) that gained, lost or reconnected a
 * step. The editor and the workspace's project saves both call this, so the
 * layout doesn't depend on which of them wrote the code first. Returns the
 * drawing's new elements (unchanged when there is nothing to do).
 */
export function settleDiagram(elements, diagramId, before) {
  const d = diagramsIn(elements).get(diagramId);
  if (!d || d.error || d.source === before) return elements;
  return (RELAID.has(d.type) ? redrawDiagram(elements, diagramId) : rearrange(elements, diagramId, before)) || elements;
}

/**
 * Lays sequence diagram or mind map `diagramId` out again from the code on
 * its tags, after a change on the canvas was written to the code. Returns the
 * drawing's new elements, or null if it can't be drawn natively.
 */
export function redrawDiagram(elements, diagramId) {
  const existing = elements.filter((e) => !e.isDeleted && diagramTag(e)?.diagramId === diagramId);
  let source = null,
    type = null,
    rev = -1;
  for (const e of existing) {
    const t = diagramTag(e);
    if ((t.rev ?? 0) > rev && typeof t.source === "string") {
      rev = t.rev ?? 0;
      source = t.source;
      type = t.type;
    }
  }
  if (!NATIVE[type]) return null;
  let fontSize = existing.map((e) => diagramTag(e).fontSize).find(Boolean);
  if (!fontSize) {
    const head = existing.find((e) => diagramTag(e).role === "node");
    fontSize = (head && existing.find((e) => e.containerId === head.id)?.fontSize) || 20;
  }
  let fresh;
  try {
    fresh = drawNative(type, source, { diagramId, fontSize, rev });
  } catch {
    return null;
  }
  const merged = NATIVE[type].merge(existing, fresh);
  const byId = new Map(merged.map((e) => [e.id, e]));
  const out = elements.map((e) => byId.get(e.id) || e);
  const seen = new Set(elements.map((e) => e.id));
  for (const e of merged) if (!seen.has(e.id)) out.push(e);
  return out;
}

export async function diagramFromMermaid(code, { diagramId = newDiagramId(), fontSize = 20 } = {}) {
  const type = diagramType(code);
  // Diagrams this editor can read are drawn with native shapes, once Mermaid
  // agrees the code is good; Mermaid needn't draw them first.
  if (NATIVE[type]) {
    let elements = null;
    try {
      elements = drawNative(type, code, { diagramId, fontSize });
    } catch (error) {
      if (!(error instanceof UnsupportedEdit)) throw error;
    }
    if (elements) {
      const { default: mermaid } = await import("mermaid");
      await mermaid.parse(code);
      return { elements, files: {}, type, twoWay: true };
    }
  }
  const { parseMermaidToExcalidraw } = await import("@excalidraw/mermaid-to-excalidraw");
  const { elements: skeleton, files } = await parseMermaidToExcalidraw(code, {
    themeVariables: { fontSize: `${fontSize}px` },
  });
  // The converter makes room for a label's <br/> but leaves it in the text.
  for (const s of skeleton) {
    if (typeof s.label?.text === "string") s.label = { ...s.label, text: decodeLabel(s.label.text) };
    if (typeof s.text === "string") s.text = decodeLabel(s.text);
  }
  let model = null;
  if (type === "flowchart") {
    try {
      model = parseFlowchart(code);
    } catch {
      model = null;
    }
  }
  const nodes = new Map((model?.nodes || []).map((n) => [n.key, n])),
    groups = new Set((model?.groups || []).map((g) => g.key));
  const meta = new Map(),
    rename = new Map(),
    pairs = new Map();
  for (const s of skeleton) {
    if (s.type === "arrow" || !s.id) continue;
    if (model && (nodes.has(s.id) || groups.has(s.id))) {
      const id = newId();
      rename.set(s.id, id);
      meta.set(id, nodes.has(s.id)
        ? { key: s.id, role: "node", shape: nodes.get(s.id).shape }
        : { key: s.id, role: "group" });
      s.id = id;
    }
  }
  for (const s of skeleton) {
    if (s.type === "arrow" && model && s.start?.id && s.end?.id) {
      const from = s.start.id,
        to = s.end.id,
        pair = `${from}->${to}`,
        n = (pairs.get(pair) || 0) + 1;
      pairs.set(pair, n);
      s.id = newId();
      meta.set(s.id, { key: `${pair}#${n}`, role: "edge" });
      s.start = { ...s.start, id: rename.get(from) || from };
      s.end = { ...s.end, id: rename.get(to) || to };
    } else if (!meta.has(s.id)) {
      const old = s.id;
      s.id = newId();
      if (old) rename.set(old, s.id);
      // A double circle's inner ring belongs to its node.
      const ring = model && (s.groupIds || []).find((g) => g.startsWith("doublecircle_"));
      meta.set(s.id, ring
        ? { key: ring.replace(/^doublecircle_|\}$/g, ""), role: "decor" }
        : { key: s.id, role: "static" });
    }
  }
  for (const s of skeleton)
    if (s.type === "arrow" && !model) {
      if (s.start?.id && rename.has(s.start.id)) s.start = { ...s.start, id: rename.get(s.start.id) };
      if (s.end?.id && rename.has(s.end.id)) s.end = { ...s.end, id: rename.get(s.end.id) };
    }
  const converted = convertToExcalidrawElements(skeleton, { regenerateIds: false });
  const tagged = converted.map((e) => {
    let m = meta.get(e.id);
    if (!m && e.containerId) {
      const c = meta.get(e.containerId);
      m = c && c.role !== "static" ? { key: c.key, role: "label" } : { key: e.id, role: "static" };
    }
    m ||= { key: e.id, role: "static" };
    return withTag(e, {
      diagramId,
      syntax: "mermaid",
      type,
      ...m,
      ...(m.role === "node" ? { elementType: e.type } : {}),
      source: code,
      rev: 0,
    });
  });
  const hint = model && layoutHint(code);
  const elements = hint ? arrange(tagged, hint, model) : tagged;
  return { elements, files: files || {}, type, twoWay: Boolean(model) };
}

/**
 * Redraws diagram `diagramId` from `code`, keeping what the user moved.
 * Returns { elements, files, type } for the whole drawing.
 */
export async function codeToCanvas(elements, diagramId, code, { fontSize = 20, origin, decorate, frameId, groupIds } = {}) {
  const fresh = await diagramFromMermaid(code, { diagramId, fontSize });
  const existing = elements.filter((e) => !e.isDeleted && diagramTag(e)?.diagramId === diagramId);
  let merged = mergeDiagram(existing, fresh.elements, { origin, decorate, frameId, groupIds });
  // A cycle or lanes diagram that gains or loses a step is laid out again, so it stays a circle or in its lanes.
  const hint = layoutHint(code);
  if (hint && existing.length) {
    // A tree is laid out again when a link changes too.
    const roles = hint === "tree" ? ["node", "edge"] : ["node"];
    const keys = (list) =>
      new Set(list.filter((e) => !e.isDeleted && roles.includes(diagramTag(e)?.role)).map((e) => `${diagramTag(e).role}:${diagramTag(e).key}`));
    const before = keys(existing),
      after = keys(merged);
    if (before.size !== after.size || [...after].some((k) => !before.has(k))) {
      let model = null;
      try {
        model = parseFlowchart(code);
      } catch {
        model = null;
      }
      const placed = new Map(arrange(merged.filter((e) => !e.isDeleted), hint, model).map((e) => [e.id, e]));
      merged = merged.map((e) => placed.get(e.id) || e);
    }
  }
  const byId = new Map(merged.map((e) => [e.id, e]));
  const out = elements.map((e) => byId.get(e.id) || e);
  const seen = new Set(elements.map((e) => e.id));
  for (const e of merged) if (!seen.has(e.id)) out.push(e);
  return { elements: out, files: fresh.files, type: fresh.type, added: merged.filter((e) => !seen.has(e.id)) };
}
