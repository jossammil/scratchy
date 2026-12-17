// Layouts Mermaid's flowchart layout doesn't do. A flowchart asks for one with
// a comment line, `%% scratchy-layout: cycle`, `lanes` or `tree`, which
// Mermaid ignores and the code editor keeps. The layout is applied to
// freshly converted elements; a drawing the user rearranged keeps its places,
// as for any flowchart.
import { diagramTag, diagramsIn, routeArrow } from "./canvas.js";
import { parseFlowchart } from "./flowchart.js";

const HINT = /^\s*%%\s*scratchy-layout:\s*([\w-]+)\s*$/m;
export const LAYOUTS = new Set(["cycle", "lanes", "tree"]);

/** The layout a flowchart's code asks for ("cycle", "lanes", "tree"), or null. */
export function layoutHint(code) {
  const m = String(code || "").match(HINT);
  return m && LAYOUTS.has(m[1]) ? m[1] : null;
}

const centre = (e) => [e.x + e.width / 2, e.y + e.height / 2];

// Moves a node to a new top-left corner, with what rides on it.
function moveTo(byId, riders, e, x, y) {
  const dx = x - e.x,
    dy = y - e.y;
  byId.set(e.id, { ...e, x, y });
  for (const r of riders.get(e.id) || []) {
    const cur = byId.get(r.id);
    byId.set(r.id, { ...cur, x: cur.x + dx, y: cur.y + dy });
  }
}

// Arrows follow their ends again; a label sits on the bow or halfway.
function reroute(byId, labels, bendOf) {
  for (const a of byId.values()) {
    if (a.type !== "arrow" || diagramTag(a)?.role !== "edge") continue;
    const from = byId.get(a.startBinding?.elementId),
      to = byId.get(a.endBinding?.elementId);
    if (!from || !to) continue;
    const routed = routeArrow(a, from, to, bendOf(from, to));
    byId.set(a.id, routed);
    const label = labels.get(a.id);
    if (label) {
      const mid = routed.points.length === 3 ? routed.points[1] : routed.points.at(-1).map((v) => v / 2);
      byId.set(label.id, {
        ...byId.get(label.id),
        x: routed.x + mid[0] - label.width / 2,
        y: routed.y + mid[1] - label.height / 2,
      });
    }
  }
}

function parts(elements) {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const nodes = new Map(),
    groups = new Map(),
    riders = new Map(),
    labels = new Map();
  for (const e of elements) {
    const t = diagramTag(e);
    if (t?.role === "node") nodes.set(t.key, e);
    if (t?.role === "group") groups.set(t.key, e);
  }
  const ride = (host, e) => (riders.get(host) || riders.set(host, []).get(host)).push(e);
  for (const e of elements) {
    const t = diagramTag(e);
    if (e.containerId) {
      const host = byId.get(e.containerId);
      if (host?.type === "arrow") labels.set(host.id, e);
      else ride(e.containerId, e);
    } else if (t?.role === "decor" && nodes.has(t.key)) ride(nodes.get(t.key).id, e);
  }
  return { byId, nodes, groups, riders, labels };
}

/** Puts the steps on a circle, in the order the code first names them, arrows bowing outward. */
function cycle(elements, model) {
  const { byId, nodes, riders, labels } = parts(elements);
  const ring = model.nodes.map((n) => nodes.get(n.key)).filter(Boolean);
  if (ring.length < 3) return elements;
  const left = Math.min(...ring.map((e) => e.x)),
    top = Math.min(...ring.map((e) => e.y));
  const span = Math.max(...ring.map((e) => Math.max(e.width, e.height)));
  const r = Math.max(170, ring.reduce((s, e) => s + Math.max(e.width, e.height) + 70, 0) / (2 * Math.PI));
  const cx = left + r + span / 2,
    cy = top + r + span / 2;
  ring.forEach((e, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / ring.length;
    moveTo(byId, riders, e, cx + r * Math.cos(a) - e.width / 2, cy + r * Math.sin(a) - e.height / 2);
  });
  reroute(byId, labels, (from, to) => {
    const [fx, fy] = centre(from),
      [tx, ty] = centre(to);
    const len = Math.hypot(tx - fx, ty - fy) || 1;
    // routeArrow bows towards (-dy, dx); flip it so the bow points away from the middle.
    const [mx, my] = [(fx + tx) / 2 - cx, (fy + ty) / 2 - cy];
    const out = Math.sign(-(ty - fy) * mx + (tx - fx) * my) || 1;
    return out * len * 0.18;
  });
  return elements.map((e) => byId.get(e.id));
}

const LANE_LABEL = 150,
  GAP_X = 70,
  GAP_Y = 36;

/** Each subgraph is a horizontal lane; steps go left to right by how far along the flow they are. */
function lanes(elements, model) {
  const { byId, nodes, groups, riders, labels } = parts(elements);
  const laneKeys = model.groups.map((g) => g.key).filter((k) => groups.has(k));
  if (!laneKeys.length) return elements;
  // A step's lane is the innermost subgraph that holds it; others share a last, unframed lane.
  const laneOf = new Map();
  for (const g of model.groups) for (const k of g.members) if (groups.has(g.key)) laneOf.set(k, g.key);
  // Column: the longest run of links leading to the step (loops can't push it past the end).
  const keys = model.nodes.map((n) => n.key).filter((k) => nodes.has(k));
  const col = new Map(keys.map((k) => [k, 0]));
  for (let pass = 0; pass < keys.length; pass++) {
    let moved = false;
    for (const e of model.edges) {
      if (!col.has(e.from) || !col.has(e.to) || e.from === e.to) continue;
      const want = Math.min(col.get(e.from) + 1, keys.length - 1);
      if (col.get(e.to) < want) {
        col.set(e.to, want);
        moved = true;
      }
    }
    if (!moved) break;
  }
  const order = [...laneKeys, null];
  const inLane = (l) => keys.filter((k) => (laneOf.get(k) ?? null) === l);
  const cellW = Math.max(...keys.map((k) => nodes.get(k).width)) + GAP_X;
  const cellH = Math.max(...keys.map((k) => nodes.get(k).height)) + GAP_Y;
  const left = Math.min(...[...nodes.values(), ...groups.values()].map((e) => e.x)),
    columns = Math.max(...col.values()) + 1;
  let y = Math.min(...[...nodes.values(), ...groups.values()].map((e) => e.y));
  for (const l of order) {
    const ks = inLane(l);
    if (l === null && !ks.length) break;
    // Steps in the same column of a lane stack.
    const stack = new Map();
    for (const k of ks) stack.set(col.get(k), (stack.get(col.get(k)) || 0) + 1);
    const rows = Math.max(1, ...stack.values());
    const h = rows * cellH + GAP_Y;
    const seen = new Map();
    for (const k of ks) {
      const e = nodes.get(k),
        c = col.get(k),
        row = seen.get(c) || 0;
      seen.set(c, row + 1);
      const rowsHere = stack.get(c);
      const top = y + (h - rowsHere * cellH) / 2 + row * cellH + GAP_Y / 2;
      moveTo(byId, riders, e, left + LANE_LABEL + c * cellW + (cellW - e.width) / 2, top + (cellH - GAP_Y - e.height) / 2);
    }
    if (l !== null) {
      const g = groups.get(l);
      byId.set(g.id, { ...g, x: left, y, width: LANE_LABEL + columns * cellW, height: h });
      for (const r of riders.get(g.id) || [])
        if (r.type === "text")
          byId.set(r.id, { ...byId.get(r.id), x: left + 14, y: y + 12, textAlign: "left", verticalAlign: "top" });
    }
    y += h;
  }
  reroute(byId, labels, () => 0);
  return elements.map((e) => byId.get(e.id));
}

const TREE_X = 40,
  TREE_Y = 70;

/**
 * Each step's first link in names its parent, as in an org chart: parents sit
 * centred above their children, a row per level, children in link order.
 */
function tree(elements, model) {
  const { byId, nodes, riders, labels } = parts(elements);
  const keys = model.nodes.map((n) => n.key).filter((k) => nodes.has(k));
  if (!keys.length) return elements;
  const parent = new Map(),
    kids = new Map(keys.map((k) => [k, []]));
  const isAncestor = (a, b) => {
    for (let p = parent.get(b); p; p = parent.get(p)) if (p === a) return true;
    return false;
  };
  for (const e of model.edges) {
    if (!nodes.has(e.from) || !nodes.has(e.to) || e.from === e.to || parent.has(e.to) || isAncestor(e.to, e.from)) continue;
    parent.set(e.to, e.from);
    kids.get(e.from).push(e.to);
  }
  const roots = keys.filter((k) => !parent.has(k));
  const depth = new Map(),
    rowH = [];
  const visit = (k, d) => {
    depth.set(k, d);
    rowH[d] = Math.max(rowH[d] || 0, nodes.get(k).height);
    for (const c of kids.get(k)) visit(c, d + 1);
  };
  for (const r of roots) visit(r, 0);
  const span = new Map();
  const spanOf = (k) => {
    if (!span.has(k)) {
      const cs = kids.get(k);
      const sum = cs.reduce((s, c) => s + spanOf(c), 0) + Math.max(0, cs.length - 1) * TREE_X;
      span.set(k, Math.max(nodes.get(k).width, sum));
    }
    return span.get(k);
  };
  const all = [...nodes.values()];
  let left = Math.min(...all.map((e) => e.x));
  const top = Math.min(...all.map((e) => e.y));
  const rowY = [];
  rowH.forEach((h, d) => (rowY[d] = d ? rowY[d - 1] + rowH[d - 1] + TREE_Y : top));
  const place = (k, x) => {
    const e = nodes.get(k),
      s = spanOf(k),
      d = depth.get(k);
    moveTo(byId, riders, e, x + (s - e.width) / 2, rowY[d] + (rowH[d] - e.height) / 2);
    const cs = kids.get(k);
    const sum = cs.reduce((t, c) => t + spanOf(c), 0) + Math.max(0, cs.length - 1) * TREE_X;
    let cx = x + (s - sum) / 2;
    for (const c of cs) {
      place(c, cx);
      cx += spanOf(c) + TREE_X;
    }
  };
  for (const r of roots) {
    place(r, left);
    left += spanOf(r) + TREE_X * 2;
  }
  reroute(byId, labels, () => 0);
  return elements.map((e) => byId.get(e.id));
}

/** Applies the layout `hint` to freshly converted flowchart elements. */
export function arrange(elements, hint, model) {
  if (!model) return elements;
  if (hint === "cycle") return cycle(elements, model);
  if (hint === "lanes") return lanes(elements, model);
  if (hint === "tree") return tree(elements, model);
  return elements;
}

const shapeOfCode = (source) => {
  try {
    const m = parseFlowchart(source);
    return JSON.stringify([m.nodes.map((n) => n.key).sort(), m.edges.map((e) => `${e.from}->${e.to}`).sort()]);
  } catch {
    return null;
  }
};

/**
 * Lays tree flowchart `diagramId` out again after a change on the canvas
 * added, removed or reconnected steps (its code was `before`). Returns the
 * drawing's new elements, or null when there is nothing to do.
 */
export function rearrange(elements, diagramId, before) {
  const d = diagramsIn(elements).get(diagramId);
  if (!d || d.type !== "flowchart" || d.error || layoutHint(d.source) !== "tree") return null;
  if (shapeOfCode(before) === shapeOfCode(d.source)) return null;
  let model;
  try {
    model = parseFlowchart(d.source);
  } catch {
    return null;
  }
  const placed = new Map(tree(d.elements, model).map((e) => [e.id, e]));
  return elements.map((e) => placed.get(e.id) || e);
}
