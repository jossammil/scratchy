// Drawing a mind map with native shapes. layoutMindmap() puts the central
// topic in the middle and its branches on both sides, the first half on the
// right from the top down and the rest on the left from the bottom up, so the
// branches go round clockwise in the order of the code. Each branch has its
// own colour. mergeMindmap() lays a fresh drawing over the old one, holding
// the central topic in place.
import { diagramTag } from "./canvas.js";
import { mergeLaidOut } from "./relayout.js";

const BRANCHES = [
  ["#1971c2", "#e7f5ff"],
  ["#2f9e44", "#ebfbee"],
  ["#e8590c", "#fff4e6"],
  ["#6741d9", "#f3f0ff"],
  ["#0c8599", "#e3fafc"],
  ["#c2255c", "#fff0f6"],
  ["#e67700", "#fff9db"],
  ["#9c36b5", "#f8f0fc"],
];
const ROOT = ["#5f3dc4", "#5f3dc4"],
  INK = "#1e1e1e";
const GAP_X = 70,
  ROOT_GAP = 90,
  GAP_Y = 14;

const randomId = () => (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^\w]/g, "").slice(0, 20);

/** A topic's box for its text size: wider and taller for round shapes. */
function boxFor(shape, t, isRoot) {
  if (shape === "circle" || shape === "cloud" || shape === "bang") {
    const w = Math.max(isRoot ? 150 : 90, t.width * 1.45 + 24),
      h = Math.max(isRoot ? 90 : 60, t.height * 1.45 + 20);
    return { w, h };
  }
  if (shape === "hexagon") return { w: Math.max(120, t.width * 1.8 + 30), h: Math.max(70, t.height * 2 + 20) };
  return { w: Math.max(isRoot ? 150 : 80, t.width + (isRoot ? 56 : 36)), h: Math.max(isRoot ? 64 : 44, t.height + (isRoot ? 32 : 20)) };
}

const ELEMENT = {
  default: { type: "rectangle", roundness: { type: 3 } },
  rect: { type: "rectangle", roundness: null },
  round: { type: "rectangle", roundness: { type: 3 } },
  circle: { type: "ellipse" },
  cloud: { type: "ellipse", strokeStyle: "dashed" },
  bang: { type: "ellipse", strokeWidth: 4 },
  hexagon: { type: "diamond", roundness: { type: 2 } },
};

/**
 * Lays out `model` (from parseMindmap). `measure(text, fontSize)` gives
 * { width, height } of a text. Returns { skeleton, meta } where skeleton is
 * for convertToExcalidrawElements and meta maps each id to its tag.
 */
export function layoutMindmap(model, { measure, fontSize = 20, newId = randomId } = {}) {
  const byKey = new Map(model.nodes.map((n) => [n.key, n]));
  const depth = new Map([[model.root, 0]]),
    branch = new Map();
  for (const n of model.nodes) {
    if (!n.parent) continue;
    depth.set(n.key, depth.get(n.parent) + 1);
    branch.set(n.key, n.parent === model.root ? byKey.get(model.root).children.indexOf(n.key) : branch.get(n.parent));
  }
  const fsOf = (k) => (depth.get(k) === 0 ? Math.round(fontSize * 1.2) : depth.get(k) === 1 ? fontSize : Math.round(fontSize * 0.9));
  const size = new Map();
  for (const n of model.nodes) {
    const t = measure(n.label || " ", fsOf(n.key));
    size.set(n.key, boxFor(n.shape, t, n.key === model.root));
  }
  // Height of each subtree, stacked top to bottom.
  const span = new Map();
  const spanOf = (k) => {
    if (span.has(k)) return span.get(k);
    const kids = byKey.get(k).children;
    const sum = kids.reduce((s, c) => s + spanOf(c), 0) + Math.max(0, kids.length - 1) * GAP_Y;
    const h = Math.max(size.get(k).h, sum);
    span.set(k, h);
    return h;
  };
  const pos = new Map();
  // side 1 grows right from x (the parent's edge); side -1 grows left.
  const place = (k, side, x, top) => {
    const { w, h } = size.get(k),
      s = spanOf(k);
    const left = side > 0 ? x : x - w;
    pos.set(k, { x: left, y: top + (s - h) / 2, side });
    stack(byKey.get(k).children, side, side > 0 ? left + w + GAP_X : left - GAP_X, top + s / 2);
  };
  const stack = (kids, side, x, mid) => {
    const total = kids.reduce((s, c) => s + spanOf(c), 0) + Math.max(0, kids.length - 1) * GAP_Y;
    let y = mid - total / 2;
    for (const c of kids) {
      place(c, side, x, y);
      y += spanOf(c) + GAP_Y;
    }
  };
  const root = byKey.get(model.root),
    rs = size.get(model.root);
  pos.set(model.root, { x: -rs.w / 2, y: -rs.h / 2, side: 0 });
  const kids = root.children,
    half = Math.ceil(kids.length / 2);
  stack(kids.slice(0, half), 1, rs.w / 2 + ROOT_GAP, 0);
  stack(kids.slice(half).reverse(), -1, -rs.w / 2 - ROOT_GAP, 0);

  const meta = new Map(),
    shapes = [],
    lines = [];
  const ids = new Map(model.nodes.map((n) => [n.key, newId()]));
  for (const n of model.nodes) {
    const p = pos.get(n.key),
      { w, h } = size.get(n.key);
    const isRoot = n.key === model.root;
    const [stroke, fill] = isRoot ? ROOT : BRANCHES[branch.get(n.key) % BRANCHES.length];
    const el = ELEMENT[n.shape] || ELEMENT.default;
    const strokeColor = n.shape === "default" && !isRoot ? "transparent" : stroke;
    const backgroundColor = fill;
    const id = ids.get(n.key);
    shapes.push({
      id,
      ...el,
      x: p.x,
      y: p.y,
      width: w,
      height: h,
      strokeColor,
      backgroundColor,
      fillStyle: "solid",
      strokeWidth: el.strokeWidth ?? (isRoot ? 2 : 1),
      roughness: 1,
      label: { text: n.label || " ", fontSize: fsOf(n.key), strokeColor: isRoot ? "#ffffff" : INK },
    });
    meta.set(id, { key: n.key, role: "node", shape: n.shape, elementType: el.type, root: isRoot || undefined, look: { strokeColor, backgroundColor } });
    if (!n.parent) continue;
    const q = pos.get(n.parent),
      ps = size.get(n.parent);
    const x1 = p.side > 0 ? q.x + ps.w : q.x,
      y1 = q.y + ps.h / 2;
    const x2 = p.side > 0 ? p.x : p.x + w,
      y2 = p.y + h / 2;
    const aid = newId();
    lines.push({
      id: aid,
      type: "arrow",
      x: x1,
      y: y1,
      points: [
        [0, 0],
        [x2 - x1, y2 - y1],
      ],
      width: Math.abs(x2 - x1),
      height: Math.abs(y2 - y1),
      strokeColor: stroke,
      strokeWidth: depth.get(n.key) === 1 ? 3 : 2,
      roughness: 1,
      startArrowhead: null,
      endArrowhead: null,
      start: { id: ids.get(n.parent) },
      end: { id },
    });
    meta.set(aid, { key: n.key, role: "edge", look: { strokeColor: stroke } });
  }
  return { skeleton: [...lines, ...shapes], meta };
}

const STYLE_KEYS = ["strokeColor", "backgroundColor", "fillStyle", "strokeWidth", "strokeStyle", "roughness", "opacity"];

/** Lays `fresh` (a mind map just drawn from its code) over `existing`, holding the central topic in place. */
export function mergeMindmap(existing, fresh, options = {}) {
  const middle = (list) => {
    const r = list.find((e) => !e.isDeleted && diagramTag(e)?.role === "node" && diagramTag(e).root);
    return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null;
  };
  const keep = (fr) => (fr.type === "text" ? ["strokeColor"] : STYLE_KEYS);
  return mergeLaidOut(existing, fresh, { ...options, anchors: [middle], keep });
}
