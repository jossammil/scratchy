// Mermaid mind maps, both ways. parseMindmap() reads the code line by line
// (indentation makes the tree), mindmapFromCanvas() reads the tree back from
// the drawing (connectors say who is whose parent; position says the order of
// siblings), and mindmapToCode() writes a changed tree into the code, moving
// each topic's line with the icon, class and comment lines under it. Code it
// can't read throws UnsupportedEdit, and the diagram is drawn one way.
import { UnsupportedEdit } from "./flowchart.js";
import { diagramTag } from "./canvas.js";

// Openers, longest first, with the closer each needs and the shape it makes.
const OPENERS = [
  ["((", "))", "circle"],
  ["))", "((", "bang"],
  ["{{", "}}", "hexagon"],
  ["(", ")", "round"],
  [")", "(", "cloud"],
  ["[", "]", "rect"],
];
export const BRACKETS = Object.fromEntries(OPENERS.map(([open, close, shape]) => [shape, [open, close]]));

const BLANK = /^\s*$/,
  COMMENT = /^\s*%%/,
  ICON = /^\s*::icon\(.*\)\s*$/,
  CLASS = /^\s*:::/;

const decode = (s) => s.replace(/<br\s*\/?>/gi, "\n");
const encode = (s) => s.replace(/\r?\n/g, "<br>");

/** Reads one topic line (without its indentation). Returns { id, label, shape, quote }. */
function readNode(text) {
  const m = /^([^()[\]{}\n]*)(.*)$/.exec(text);
  const id = m[1].trim(),
    rest = m[2].trim();
  if (!rest) {
    if (!id) throw new UnsupportedEdit("an empty line it can't read");
    return { id: null, label: decode(id), shape: "default", quote: null, bare: true };
  }
  if (/^\(-|^-\)/.test(rest)) throw new UnsupportedEdit("a topic shape it doesn't know");
  const op = OPENERS.find(([open]) => rest.startsWith(open));
  if (!op) throw new UnsupportedEdit("a topic it can't read");
  const [open, close, shape] = op;
  let body = rest.slice(open.length),
    label,
    quote = null;
  if (body.startsWith('"`')) {
    const end = body.indexOf('`"', 2);
    if (end < 0) throw new UnsupportedEdit("a Markdown string over several lines");
    label = body.slice(2, end);
    quote = '"`';
    body = body.slice(end + 2);
  } else if (body.startsWith('"')) {
    const end = body.indexOf('"', 1);
    if (end < 0) throw new UnsupportedEdit("a quoted text it can't read");
    label = body.slice(1, end);
    quote = '"';
    body = body.slice(end + 1);
  } else {
    const t = /^[^)\]([}]*/.exec(body)[0];
    label = t;
    body = body.slice(t.length);
  }
  if (body.trim() !== close) throw new UnsupportedEdit("a topic it can't read");
  if (!label.trim() && !quote) throw new UnsupportedEdit("a topic with no text");
  return { id: id || null, label: decode(quote ? label : label.trim()), shape, quote, bare: false };
}

/**
 * Reads mind map code. Returns { type: "mindmap", nodes, root, lines,
 * step } where nodes are in line order, each { key, id, label, shape, quote,
 * bare, text, indent, line, parent, children }; keys are the topic's ID, or
 * its text, with #2, #3… for repeats.
 */
export function parseMindmap(source) {
  const lines = String(source).split("\n");
  let i = 0;
  if (/^\s*---\s*$/.test(lines[0] || "")) {
    i = 1;
    while (i < lines.length && !/^\s*---\s*$/.test(lines[i])) i++;
    i++;
  }
  while (i < lines.length && (BLANK.test(lines[i]) || COMMENT.test(lines[i]))) i++;
  if (!/^\s*mindmap\s*$/.test(lines[i] || "")) throw new UnsupportedEdit("a mind map header it can't read");
  const nodes = [],
    seen = new Map();
  for (i++; i < lines.length; i++) {
    const line = lines[i];
    if (BLANK.test(line) || COMMENT.test(line)) continue;
    if (ICON.test(line) || CLASS.test(line)) {
      if (!nodes.length) throw new UnsupportedEdit("an icon or class before the first topic");
      continue;
    }
    if (/^\s*::/.test(line)) throw new UnsupportedEdit("a decoration it can't read");
    const indent = /^\s*/.exec(line)[0],
      text = line.slice(indent.length).trimEnd();
    const n = readNode(text);
    let parent = null;
    for (let k = nodes.length - 1; k >= 0; k--)
      if (nodes[k].indent.length < indent.length) {
        parent = nodes[k];
        break;
      }
    if (nodes.length && !parent) throw new UnsupportedEdit("more than one central topic");
    const base = n.id ?? n.label,
      count = (seen.get(base) || 0) + 1;
    seen.set(base, count);
    const node = { ...n, key: count > 1 ? `${base}#${count}` : base, text, indent, line: i, parent: parent?.key ?? null, children: [] };
    parent?.children.push(node.key);
    nodes.push(node);
  }
  if (!nodes.length) throw new UnsupportedEdit("a mind map with no topics");
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  let step = null;
  for (const n of nodes) {
    const p = n.parent && byKey.get(n.parent);
    if (p && n.indent.startsWith(p.indent)) {
      step = n.indent.slice(p.indent.length);
      break;
    }
  }
  return { type: "mindmap", nodes, root: nodes[0].key, lines, step: step || "  " };
}

/** The tree a model or a wanted tree stands for, without keys or positions: for comparing. */
export function plainTree(nodes, root) {
  const byKey = new Map(nodes.map((n) => [n.key, n]));
  const walk = (k) => {
    const n = byKey.get(k);
    return { label: n.label, shape: n.shape, children: n.children.map(walk) };
  };
  return walk(root);
}

export const sameTree = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const SHAPE_TYPES = new Set(["rectangle", "diamond", "ellipse"]);

/** The mind map shape an element stands for, keeping the original when its type is unchanged. */
export const TOPIC_SHAPES = new Set(["default", ...OPENERS.map((o) => o[2])]);

/** The mind map shape for a new topic drawn as an Excalidraw shape. */
export const topicShapeFor = (type, round) => (type === "ellipse" ? "circle" : type === "diamond" ? "hexagon" : round ? "round" : "rect");

export function topicShape(e) {
  const t = diagramTag(e);
  if (t?.shape && TOPIC_SHAPES.has(t.shape) && t.elementType === e.type) {
    if (e.type === "rectangle" && t.shape === "rect" && e.roundness) return "round";
    if (e.type === "rectangle" && t.shape === "round" && !e.roundness) return "rect";
    return t.shape;
  }
  return topicShapeFor(e.type, Boolean(e.roundness));
}

const boundText = (e, byId) => {
  const b = (e?.boundElements || []).find((x) => x.type === "text");
  const t = b && byId.get(b.id);
  return t && !t.isDeleted ? t : null;
};
const centre = (e) => [e.x + e.width / 2, e.y + e.height / 2];
// Clockwise from twelve o'clock, as the layout puts the main branches.
const clockwise = (root, e) => {
  const [rx, ry] = centre(root),
    [x, y] = centre(e);
  const a = Math.atan2(x - rx, -(y - ry));
  return a < 0 ? a + 2 * Math.PI : a;
};

/**
 * Reads the tree from the drawing. Returns { nodes, root, edgeOf, stale }:
 * nodes in tree order, each { elementId, old (its key in `model`, or null
 * for a new topic), label, shape, parent (element id), children }; edgeOf
 * maps a topic to the connector that joins it to its parent; stale lists
 * connectors no longer part of the tree.
 */
export function mindmapFromCanvas(elements, diagramId, model) {
  const live = elements.filter((e) => !e.isDeleted),
    byId = new Map(live.map((e) => [e.id, e]));
  const oldNodes = new Map(model.nodes.map((n) => [n.key, n]));
  const nodes = new Map();
  for (const e of live) {
    const t = diagramTag(e);
    if (t?.diagramId !== diagramId || t.role !== "node" || !SHAPE_TYPES.has(e.type)) continue;
    nodes.set(e.id, { elementId: e.id, old: oldNodes.has(t.key) ? t.key : null });
  }
  const arrows = live.filter((a) => a.type === "arrow" && (!diagramTag(a) || diagramTag(a).diagramId === diagramId));
  const ends = (a) => [a.startBinding?.elementId, a.endBinding?.elementId];
  const parent = new Map(),
    edgeOf = new Map();
  // Shapes drawn and connected to a topic join as its subtopics.
  for (let changed = true; changed; ) {
    changed = false;
    for (const a of arrows) {
      const [s, t] = ends(a);
      for (const [known, other] of [[s, t], [t, s]]) {
        if (!nodes.has(known) || !other || nodes.has(other)) continue;
        const shape = byId.get(other);
        if (!shape || !SHAPE_TYPES.has(shape.type) || diagramTag(shape)) continue;
        nodes.set(other, { elementId: other, old: null });
        parent.set(other, known);
        edgeOf.set(other, a.id);
        changed = true;
      }
    }
  }
  const elementOf = new Map([...nodes.values()].filter((n) => n.old).map((n) => [n.old, n.elementId]));
  const root = elementOf.get(model.root);
  if (!root) throw new UnsupportedEdit("a mind map without its central topic");
  // Topics keep their parent unless a connector says otherwise; a deleted parent's subtopics move up.
  for (const n of nodes.values()) {
    if (!n.old || n.elementId === root) continue;
    let p = oldNodes.get(n.old).parent;
    while (p && !elementOf.has(p)) p = oldNodes.get(p).parent;
    parent.set(n.elementId, elementOf.get(p ?? model.root));
  }
  const links = [];
  for (const a of arrows) {
    const [s, t] = ends(a);
    if (!nodes.has(s) || !nodes.has(t) || s === t || edgeOf.get(t) === a.id || edgeOf.get(s) === a.id) continue;
    const tag = diagramTag(a),
      from = nodes.get(s),
      to = nodes.get(t);
    if (tag?.role === "edge" && to.old && tag.key === to.old && from.old && oldNodes.get(to.old).parent === from.old) {
      if (!edgeOf.has(t)) edgeOf.set(t, a.id);
    } else links.push([s, t, a.id]);
  }
  const isAncestor = (a, b) => {
    for (let p = parent.get(b); p; p = parent.get(p)) if (p === a) return true;
    return false;
  };
  // New connections: a new topic hangs off the one it's connected to; otherwise the arrow points parent to child.
  for (const [s, t, id] of links) {
    const fresh = (x) => !nodes.get(x).old;
    let p = s,
      c = t;
    if (fresh(s) && !fresh(t)) [p, c] = [t, s];
    if (c === root || isAncestor(c, p)) [p, c] = [c, p];
    if (c === root || isAncestor(c, p)) throw new UnsupportedEdit("a connection that makes a loop");
    parent.set(c, p);
    edgeOf.set(c, id);
  }
  for (const n of nodes.values()) if (n.elementId !== root && !parent.has(n.elementId)) parent.set(n.elementId, root);
  // The connector that ended up joining each topic; any other one between topics is stale.
  for (const [c, p] of parent) {
    const id = edgeOf.get(c);
    const a = id && byId.get(id);
    if (!a || !ends(a).includes(p)) {
      const match = arrows.find((x) => ends(x).includes(c) && ends(x).includes(p));
      if (match) edgeOf.set(c, match.id);
      else edgeOf.delete(c);
    }
  }
  const used = new Set(edgeOf.values());
  const stale = arrows
    .filter((a) => !used.has(a.id) && (diagramTag(a)?.role === "edge" || (nodes.has(ends(a)[0]) && nodes.has(ends(a)[1]))))
    .map((a) => a.id);

  const kids = new Map();
  for (const [c, p] of parent) (kids.get(p) || kids.set(p, []).get(p)).push(c);
  const rootEl = byId.get(root);
  for (const [p, list] of kids) {
    const order = p === root ? (e) => [clockwise(rootEl, e), 0] : (e) => [centre(e)[1], centre(e)[0]];
    list.sort((a, b) => {
      const [a1, a2] = order(byId.get(a)),
        [b1, b2] = order(byId.get(b));
      return a1 - b1 || a2 - b2;
    });
  }
  const out = [];
  const walk = (id, depth) => {
    const e = byId.get(id),
      text = boundText(e, byId);
    out.push({
      elementId: id,
      old: nodes.get(id).old,
      label: text ? (text.originalText ?? text.text ?? "") : "",
      shape: topicShape(e),
      parent: parent.get(id) ?? null,
      depth,
      children: kids.get(id) || [],
    });
    for (const c of kids.get(id) || []) walk(c, depth + 1);
  };
  walk(root, 0);
  return { nodes: out, root, edgeOf, stale };
}

const BARE_OK = (s) => s.trim() && !/[()[\]{}\n]/.test(s) && !/^\s*(::|%%)/.test(s) && s === s.trim();

/** A topic's line text (no indentation) for `label` and `shape`, keeping what it can of `old`. */
function nodeText(label, shape, old) {
  label = label.trim() ? label : "Topic";
  if (old && old.label === label && old.shape === shape) return old.text;
  if (shape === "default") {
    if (old && old.id && !old.bare) throw new UnsupportedEdit("a topic with an ID and no border");
    if (!BARE_OK(label)) throw new UnsupportedEdit("brackets or line breaks in a topic with no border");
    return label;
  }
  const [open, close] = BRACKETS[shape];
  const text = encode(label);
  let body;
  if (old?.quote === '"`' && !/[`"]/.test(text)) body = '"`' + text + '`"';
  else if (old?.quote === '"' || /[()[\]{}]/.test(text) || text !== text.trim()) {
    if (text.includes('"')) throw new UnsupportedEdit("quotes in a topic with brackets in it");
    body = `"${text}"`;
  } else body = text;
  const id = old && !old.bare ? old.id : null;
  return `${id ?? ""}${open}${body}${close}`;
}

/** Writes the tree `want` (from mindmapFromCanvas) into `source`, as parsed in `model`. */
export function patchMindmap(source, model, want) {
  const lines = model.lines;
  const oldByKey = new Map(model.nodes.map((n) => [n.key, n]));
  let last = lines.length - 1;
  while (last > model.nodes.at(-1).line && BLANK.test(lines[last])) last--;
  const unitEnd = new Map(model.nodes.map((n, i) => [n.key, i + 1 < model.nodes.length ? model.nodes[i + 1].line : last + 1]));
  const out = lines.slice(0, model.nodes[0].line);
  const byEl = new Map(want.nodes.map((n) => [n.elementId, n]));
  const indentOf = new Map();
  for (const n of want.nodes) {
    const old = n.old && oldByKey.get(n.old);
    const p = n.parent && byEl.get(n.parent);
    let indent;
    if (!p) indent = old ? old.indent : model.nodes[0].indent;
    else {
      const pi = indentOf.get(n.parent),
        oldParent = old?.parent && oldByKey.get(old.parent);
      indent =
        old && oldParent && p.old === oldParent.key && old.indent.startsWith(oldParent.indent) && old.indent.length > oldParent.indent.length
          ? pi + old.indent.slice(oldParent.indent.length)
          : pi + model.step;
    }
    indentOf.set(n.elementId, indent);
    out.push(indent + nodeText(n.label, n.shape, old));
    if (!old) continue;
    for (let k = old.line + 1; k < unitEnd.get(old.key); k++) {
      const line = lines[k];
      if (BLANK.test(line) || indent === old.indent) out.push(line);
      else out.push(line.startsWith(old.indent) ? indent + line.slice(old.indent.length) : indent + line.trimStart());
    }
  }
  out.push(...lines.slice(last + 1));
  const code = out.join("\n");
  let check;
  try {
    check = parseMindmap(code);
  } catch {
    throw new UnsupportedEdit("a change this editor can't write safely");
  }
  const wanted = plainTree(
    want.nodes.map((n) => ({ key: n.elementId, label: n.label.trim() ? n.label : "Topic", shape: n.shape, children: n.children })),
    want.root,
  );
  if (!sameTree(plainTree(check.nodes, check.root), wanted)) throw new UnsupportedEdit("a change this editor can't write safely");
  return { code, model: check };
}

/**
 * The code the drawing of mind map `diagramId` now shows. Returns null when
 * nothing changed, or { source, assign } where assign maps element ids to
 * the { key, role } tags they need. Throws UnsupportedEdit when the change
 * can't be written.
 */
export function mindmapToCode(elements, diagramId, source) {
  const model = parseMindmap(source);
  const want = mindmapFromCanvas(elements, diagramId, model);
  const plain = plainTree(
    want.nodes.map((n) => ({ key: n.elementId, label: n.label.trim() ? n.label : "Topic", shape: n.shape, children: n.children })),
    want.root,
  );
  const same = sameTree(plainTree(model.nodes, model.root), plain);
  let next = source,
    keys = model.nodes.map((n) => n.key);
  if (!same) {
    const { code, model: written } = patchMindmap(source, model, want);
    next = code;
    keys = written.nodes.map((n) => n.key);
  }
  const live = elements.filter((e) => !e.isDeleted),
    byId = new Map(live.map((e) => [e.id, e]));
  const assign = new Map();
  const set = (id, tag) => {
    const e = byId.get(id),
      t = diagramTag(e);
    if (!e) return;
    if (t?.diagramId === diagramId && t.key === tag.key && t.role === tag.role && (tag.role !== "node" || t.shape === tag.shape)) return;
    assign.set(id, tag);
  };
  want.nodes.forEach((n, i) => {
    const key = keys[i],
      e = byId.get(n.elementId);
    set(n.elementId, { key, role: "node", shape: n.shape, elementType: e.type });
    const text = boundText(e, byId);
    if (text) set(text.id, { key, role: "label" });
    const edge = want.edgeOf.get(n.elementId);
    if (edge) {
      set(edge, { key, role: "edge" });
      const t = boundText(byId.get(edge), byId);
      if (t) set(t.id, { key, role: "label" });
    }
  });
  for (const id of want.stale) set(id, { key: `stale:${id}`, role: "decor" });
  if (same && !assign.size) return null;
  return { source: next, assign };
}
