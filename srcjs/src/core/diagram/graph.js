// Diagrams of boxes joined by links (class, ER and state diagrams), shared
// between their readers. Each type (class.js, er.js, state.js) knows its own
// syntax; this module draws a parsed diagram with native shapes, reads the
// drawing back, and writes changes into the code with the smallest edits it
// can: a changed box or link rewrites its own lines, a new one is added at
// the end, a removed one loses its lines, and everything else (comments,
// styles, lines it doesn't touch) stays as it was. Boxes keep the places the
// user gave them, as flowchart steps do.
import { diagramTag } from "./canvas.js";
import { UnsupportedEdit } from "./flowchart.js";
import { layered, arrowPath } from "./graph-layout.js";

const SHAPE_TYPES = new Set(["rectangle", "diamond", "ellipse"]);
export const BLANK = /^\s*(%%.*)?$/;

const randomId = () => (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^\w]/g, "").slice(0, 20);

/**
 * The statements of diagram code after its frontmatter and `header` line.
 * Returns { lines, first } where first is the index of the line after the
 * header. Throws UnsupportedEdit without the header.
 */
export function bodyOf(source, header) {
  const lines = String(source ?? "").split("\n");
  let i = 0;
  if (/^\s*---\s*$/.test(lines[0] || "")) {
    i = 1;
    while (i < lines.length && !/^\s*---\s*$/.test(lines[i])) i++;
    i++;
  }
  while (i < lines.length && BLANK.test(lines[i])) i++;
  if (i >= lines.length || !header.test(lines[i])) throw new UnsupportedEdit("a diagram without its header");
  return { lines, first: i + 1 };
}

/** Where new lines go: after the last statement, with its indentation. */
export function tailOf(lines, first) {
  let last = lines.length - 1;
  while (last >= first && BLANK.test(lines[last])) last--;
  let indent = "  ";
  for (let i = first; i < lines.length; i++)
    if (!BLANK.test(lines[i])) {
      indent = lines[i].match(/^\s*/)[0] || "  ";
      break;
    }
  return { insertAt: Math.max(first, last + 1), indent };
}

const textOf = (container, byId) => {
  const b = (container?.boundElements || []).find((x) => x.type === "text");
  const t = b && byId.get(b.id);
  return t && !t.isDeleted ? t : null;
};
export const labelText = (container, byId) => {
  const t = textOf(container, byId);
  return t ? (t.originalText ?? t.text ?? "") : "";
};

/**
 * The boxes and links of diagram `diagramId` as drawn. Shapes joined to it
 * by arrows become boxes, transitively. A box or link keeps its key (`old`)
 * only once: a copy pasted from it is new. Returns { nodes: [{ elementId,
 * element, old, text }], edges: [{ elementId, element, from, to, old,
 * text }] } with from and to element ids, in drawing order.
 */
export function readCanvas(elements, diagramId, model) {
  const live = elements.filter((e) => !e.isDeleted),
    byId = new Map(live.map((e) => [e.id, e]));
  const oldKeys = new Set(model.nodes.map((n) => n.key)),
    oldEdges = new Map(model.edges.map((e) => [e.key, e]));
  const nodes = new Map(),
    claimed = new Set();
  for (const e of live) {
    const t = diagramTag(e);
    if (t?.diagramId !== diagramId || t.role !== "node" || !SHAPE_TYPES.has(e.type)) continue;
    const old = oldKeys.has(t.key) && !claimed.has(t.key) ? t.key : null;
    if (old) claimed.add(old);
    nodes.set(e.id, { elementId: e.id, element: e, old, text: labelText(e, byId) });
  }
  const arrows = live.filter((e) => e.type === "arrow" && (!diagramTag(e) || diagramTag(e).diagramId === diagramId));
  const ends = (a) => [a.startBinding?.elementId, a.endBinding?.elementId];
  for (let changed = true; changed; ) {
    changed = false;
    for (const a of arrows) {
      const [s, t] = ends(a);
      for (const [here, there] of [[s, t], [t, s]]) {
        if (!nodes.has(here) || !there || nodes.has(there)) continue;
        const shape = byId.get(there);
        if (!shape || !SHAPE_TYPES.has(shape.type) || diagramTag(shape)) continue;
        nodes.set(shape.id, { elementId: shape.id, element: shape, old: null, text: labelText(shape, byId) });
        changed = true;
      }
    }
  }
  const edges = [],
    taken = new Set();
  for (const a of arrows) {
    const [s, t] = ends(a);
    if (!nodes.has(s) || !nodes.has(t)) continue;
    const tag = diagramTag(a),
      was = tag?.role === "edge" && oldEdges.get(tag.key);
    const old =
      was && !taken.has(tag.key) && was.from === nodes.get(s).old && was.to === nodes.get(t).old ? tag.key : null;
    if (old) taken.add(old);
    edges.push({ elementId: a.id, element: a, from: s, to: t, old, text: labelText(a, byId), shown: tag?.shown });
  }
  return { nodes: [...nodes.values()], edges, byId };
}

/** Numbers links by their ends in source order: A->B#1, A->B#2… */
export function edgeKeys(edges) {
  const counts = new Map();
  for (const e of edges) {
    const pair = `${e.from}->${e.to}`,
      n = (counts.get(pair) || 0) + 1;
    counts.set(pair, n);
    e.key = `${pair}#${n}`;
  }
  return edges;
}

const plain = (kind, model) => ({
  nodes: model.nodes
    .filter((n) => !kind.skipNode?.(n))
    .map((n) => `${n.key}\u0001${kind.sigNode(n)}`)
    .sort(),
  edges: model.edges.map((e) => `${e.from}\u0001${e.to}\u0001${kind.sigEdge(e)}`).sort(),
});
const samePlain = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** `line` with the name `from` changed to `to`, outside quotes and comments. */
export function renameIn(line, from, to) {
  if (/^\s*%%/.test(line)) return line;
  const re = new RegExp(`(^|[^\\p{L}\\p{N}_-])${escape(from)}(?=$|[^\\p{L}\\p{N}_-])`, "gu");
  return line
    .split('"')
    .map((part, i) => (i % 2 ? part : part.replace(re, (_, pre) => pre + to)))
    .join('"');
}

/**
 * Writes `want` (the diagram as drawn) into `model.lines`. Returns the new
 * code. Throws UnsupportedEdit when the result doesn't read back as `want`.
 */
export function patchGraph(kind, model, want) {
  const { lines } = model;
  const ops = new Map();
  const put = (i, list) => {
    if (ops.has(i) && JSON.stringify(ops.get(i)) !== JSON.stringify(list)) throw new UnsupportedEdit("two changes to one line");
    ops.set(i, list);
  };
  const oldNodes = new Map(model.nodes.map((n) => [n.key, n])),
    oldEdges = new Map(model.edges.map((e) => [e.key, e]));
  const keptNodes = new Set(want.nodes.filter((n) => n.old).map((n) => n.old)),
    keptEdges = new Set(want.edges.filter((e) => e.old).map((e) => e.old));
  const renames = new Map();
  for (const n of want.nodes) if (n.old && n.old !== n.key) renames.set(n.old, n.key);
  // Removed boxes and links lose their lines; so do styles aimed at a removed box.
  for (const n of model.nodes) if (!keptNodes.has(n.key)) for (const i of [...n.defs, ...(n.refs || [])]) put(i, []);
  for (const e of model.edges) if (!keptEdges.has(e.key)) put(e.line, []);
  const append = [];
  for (const n of want.nodes) {
    if (!n.old) continue;
    const old = oldNodes.get(n.old);
    if (kind.sigNode(old) === kind.sigNode(n)) continue;
    const edit = kind.nodeEdit(old, n, model);
    for (const [i, list] of edit.replace) put(i, list);
    append.push(...edit.append);
  }
  for (const n of want.nodes) if (!n.old) append.push(...kind.nodeLines(n, model));
  const rename = (k) => renames.get(k) ?? k;
  for (const e of want.edges) {
    if (!e.old) continue;
    const old = oldEdges.get(e.old);
    if (kind.sigEdge(old) !== kind.sigEdge(e)) put(old.line, [kind.edgeLine(e, old, lines[old.line])]);
  }
  for (const e of want.edges) if (!e.old) append.push(kind.edgeLine(e));

  const write = (extra) => {
    const out = [];
    lines.forEach((line, i) => {
      if (i === model.insertAt) out.push(...extra.map((l) => model.indent + l));
      if (ops.has(i)) out.push(...ops.get(i));
      else {
        let next = line;
        for (const [from, to] of renames) next = renameIn(next, from, to);
        out.push(next);
      }
    });
    if (model.insertAt >= lines.length) out.push(...extra.map((l) => model.indent + l));
    return out.join("\n");
  };
  const wanted = plain(kind, { nodes: want.nodes, edges: want.edges.map((e) => ({ ...e, from: rename(e.from), to: rename(e.to) })) });
  const read = (code) => {
    try {
      return kind.parse(code);
    } catch {
      throw new UnsupportedEdit("a change this editor can't write safely");
    }
  };
  let code = write(append),
    check = read(code);
  // A box whose only mention was a removed link is declared on its own.
  const present = new Set(check.nodes.map((n) => n.key));
  const missing = want.nodes.filter((n) => !present.has(n.key) && !kind.skipNode?.(n));
  if (missing.length) {
    code = write([...append, ...missing.flatMap((n) => kind.declare(n))]);
    check = read(code);
  }
  if (!samePlain(plain(kind, check), wanted)) throw new UnsupportedEdit("a change this editor can't write safely");
  return { code, model: check };
}

/**
 * The code the drawing of diagram `diagramId` now shows. Returns null when
 * nothing changed, or { source, assign } where assign maps element ids to
 * the { key, role } tags they need. Throws UnsupportedEdit when the change
 * can't be written.
 */
export function graphToCode(kind, elements, diagramId, source) {
  const model = kind.parse(source);
  const canvas = readCanvas(elements, diagramId, model);
  const oldNodes = new Map(model.nodes.map((n) => [n.key, n])),
    oldEdges = new Map(model.edges.map((e) => [e.key, e]));
  const taken = new Set(model.nodes.map((n) => n.key));
  const byElement = new Map(),
    nodes = [];
  // Boxes that were there first, so their names stay theirs; then new ones.
  for (const c of [...canvas.nodes.filter((c) => c.old), ...canvas.nodes.filter((c) => !c.old)]) {
    const n = { ...kind.fromCanvas(c, c.old ? oldNodes.get(c.old) : null, taken), elementId: c.elementId, old: c.old };
    nodes.push(n);
    byElement.set(c.elementId, n);
  }
  const names = new Set();
  for (const n of nodes) {
    if (names.has(n.key)) throw new UnsupportedEdit("two boxes with the same name");
    names.add(n.key);
  }
  const edges = canvas.edges
    .map((c, i) => {
      const old = c.old ? oldEdges.get(c.old) : null;
      return {
        ...kind.edgeFromCanvas(c, old, byElement.get(c.from), byElement.get(c.to)),
        from: byElement.get(c.from).key,
        to: byElement.get(c.to).key,
        elementId: c.elementId,
        old: c.old,
        order: old ? old.line : Infinity,
        i,
      };
    })
    .sort((a, b) => a.order - b.order || a.i - b.i);
  const want = { nodes, edges };
  const before = plain(kind, model),
    now = plain(kind, { nodes, edges });
  let next = source;
  const renamed = nodes.some((n) => n.old && n.old !== n.key);
  if (!samePlain(before, now) || renamed) next = patchGraph(kind, model, want).code;
  // Links take the keys the code gives them, numbered in the order written.
  edgeKeys(edges);

  const assign = new Map();
  const set = (id, tag) => {
    const e = canvas.byId.get(id),
      t = diagramTag(e);
    if (!e) return;
    if (t?.diagramId === diagramId && t.key === tag.key && t.role === tag.role && (tag.role !== "node" || (t.shape === tag.shape && t.elementType === tag.elementType)))
      return;
    assign.set(id, tag);
  };
  for (const n of nodes) {
    const e = canvas.byId.get(n.elementId);
    set(n.elementId, { key: n.key, role: "node", shape: n.shape, elementType: e.type });
    const t = textOf(e, canvas.byId);
    if (t) set(t.id, { key: n.key, role: "label" });
  }
  for (const l of edges) {
    set(l.elementId, { key: l.key, role: "edge" });
    const t = textOf(canvas.byId.get(l.elementId), canvas.byId);
    if (t) set(t.id, { key: l.key, role: "label" });
  }
  if (next === source && !assign.size) return null;
  return { source: next, assign };
}

/**
 * Draws `model` (from kind.parse) as boxes and arrows in a layered layout.
 * `measure(text, fontSize)` gives { width, height } of a text. Returns
 * { skeleton, meta } where skeleton is for convertToExcalidrawElements and
 * meta maps each id to its tag.
 */
export function layoutGraph(kind, model, { measure, fontSize = 20, newId = randomId } = {}) {
  const boxes = new Map(model.nodes.map((n) => [n.key, kind.box(n, { measure, fontSize })]));
  const { pos, waypoints } = layered(
    model.nodes.map((n) => ({ key: n.key, w: boxes.get(n.key).w, h: boxes.get(n.key).h })),
    model.edges,
    { dir: model.direction || "TB", ...(kind.spacing || {}) },
  );
  const meta = new Map(),
    shapes = [],
    arrows = [];
  const ids = new Map(model.nodes.map((n) => [n.key, newId()]));
  const placed = new Map();
  for (const n of model.nodes) {
    const b = boxes.get(n.key),
      p = pos.get(n.key),
      id = ids.get(n.key);
    placed.set(n.key, { x: p.x, y: p.y, w: b.w, h: b.h, type: b.element.type });
    shapes.push({ id, ...b.element, x: p.x, y: p.y, width: b.w, height: b.h, ...(b.label ? { label: b.label } : {}) });
    meta.set(id, { key: n.key, role: "node", shape: b.shape, elementType: b.element.type });
  }
  // Links between the same two boxes, either way, bow apart far enough to clear their labels.
  const labelFs = Math.round(fontSize * 0.8);
  const pairOf = (e) => (e.from < e.to ? `${e.from}|${e.to}` : `${e.to}|${e.from}`);
  const pairs = new Map();
  model.edges.forEach((e, i) => {
    if (e.from !== e.to) (pairs.get(pairOf(e)) || pairs.set(pairOf(e), []).get(pairOf(e))).push(i);
  });
  const bendOf = (e, i) => {
    const list = pairs.get(pairOf(e)) || [];
    if (list.length < 2) return 0;
    const widest = Math.max(...list.map((j) => (kind.arrow(model.edges[j]).label ? measure(kind.arrow(model.edges[j]).label, labelFs).width : 0)));
    const step = Math.max(50, widest + 16);
    // Measured on the pair's own direction, so links that run the other way bow to the same side.
    const sign = e.from < e.to ? 1 : -1;
    return sign * (list.indexOf(i) - (list.length - 1) / 2) * step;
  };
  model.edges.forEach((e, i) => {
    const a = placed.get(e.from),
      b = placed.get(e.to);
    if (!a || !b) return;
    const bend = bendOf(e, i);
    const path = arrowPath(a, b, { via: waypoints.get(i) || [], bend, typeA: a.type, typeB: b.type });
    const look = kind.arrow(e);
    const id = newId();
    const xs = path.points.map((p) => p[0]),
      ys = path.points.map((p) => p[1]);
    arrows.push({
      id,
      type: "arrow",
      x: path.x,
      y: path.y,
      points: path.points,
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
      roundness: path.points.length > 2 ? { type: 2 } : null,
      strokeColor: "#1e1e1e",
      strokeWidth: 2,
      roughness: 1,
      startArrowhead: look.startArrowhead ?? null,
      endArrowhead: look.endArrowhead ?? null,
      strokeStyle: look.strokeStyle || "solid",
      start: { id: ids.get(e.from) },
      end: { id: ids.get(e.to) },
      ...(look.label ? { label: { text: look.label, fontSize: labelFs } } : {}),
    });
    meta.set(id, { key: e.key, role: "edge", ...(look.label && look.label !== e.label ? { shown: look.label } : {}) });
  });
  return { skeleton: [...shapes, ...arrows], meta };
}

/** The lines of a box's text, trimmed, without blank ones. */
export const textLines = (text) =>
  String(text ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);

/** A label written by the drawing with extra parts (such as cardinalities) around it, read back. */
export function strip(text, shown, before, after) {
  if (shown !== undefined && text === shown) return null;
  let t = text.trim();
  const sep = " · ";
  if (before && t.startsWith(before + sep)) t = t.slice(before.length + sep.length);
  else if (before && t === before) t = "";
  if (after && t.endsWith(sep + after)) t = t.slice(0, -(after.length + sep.length));
  else if (after && t === after) t = "";
  return t.trim();
}
