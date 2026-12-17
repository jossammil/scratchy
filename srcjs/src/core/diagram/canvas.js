// Diagrams on the canvas. Every element made from diagram code is tagged
// customData.scratchy.diagram = { diagramId, syntax, type, key, role, source,
// rev, shape }, where key is the node, link or subgraph it draws and role is
// node | label | edge | group | decor | static. The source travels on the tags
// (the highest rev wins), so a drawing carries its own code.
//
// modelFromCanvas() reads a flowchart back from its elements; mergeDiagram()
// brings freshly converted elements into a drawing by key, so what the user
// moved or styled stays put.

import { mergeSequence } from "./sequence-layout.js";
import { mergeMindmap } from "./mindmap-layout.js";
import { markOf, cardinalityOf } from "./heads.js";

export const diagramTag = (e) => e?.customData?.scratchy?.diagram || null;

export function withTag(e, tag) {
  return {
    ...e,
    customData: { ...e.customData, scratchy: { ...e.customData?.scratchy, diagram: tag } },
  };
}

const bump = (e) => ({
  ...e,
  version: (e.version || 1) + 1,
  versionNonce: Math.floor(Math.random() * 2 ** 31),
  updated: Date.now(),
});

const SHAPE_TYPES = new Set(["rectangle", "diamond", "ellipse"]);

/** The diagrams in a drawing: Map diagramId -> { source, type, syntax, rev, elements }. */
export function diagramsIn(elements) {
  const found = new Map();
  for (const e of elements || []) {
    if (e.isDeleted) continue;
    const t = diagramTag(e);
    if (!t?.diagramId) continue;
    let d = found.get(t.diagramId);
    if (!d) {
      d = { diagramId: t.diagramId, rev: -1, elements: [] };
      found.set(t.diagramId, d);
    }
    d.elements.push(e);
    if ((t.rev ?? 0) > d.rev && typeof t.source === "string") {
      d.rev = t.rev ?? 0;
      d.source = t.source;
      d.type = t.type;
      d.syntax = t.syntax;
      d.error = t.error || null;
    }
  }
  return found;
}

const labelOf = (container, byId) => {
  const bound = (container.boundElements || []).find((b) => b.type === "text");
  const text = bound && byId.get(bound.id);
  return text && !text.isDeleted ? (text.originalText ?? text.text ?? "") : "";
};

/** The flowchart shape an element stands for, keeping the original when its type is unchanged. */
function shapeOf(e) {
  const t = diagramTag(e);
  if (t?.shape && t.elementType === e.type) {
    // Excalidraw's Edges control switches a box between square and rounded.
    if (e.type === "rectangle" && (t.shape === "round" || t.shape === "stadium") && !e.roundness) return "square";
    if (e.type === "rectangle" && t.shape === "square" && e.roundness) return "round";
    return t.shape;
  }
  if (e.type === "diamond") return "diamond";
  if (e.type === "ellipse") return "circle";
  return e.roundness ? "round" : "square";
}

const ARROWHEAD = (h) => (!h ? "none" : h === "circle" || h === "dot" || h === "circle_outline" ? "circle" : h === "bar" ? "cross" : "arrow");

/** What a link's look means in diagram `type`: arrows that mean the same aren't restyled by a merge. */
function linkMeaning(arrow, type) {
  const dashed = Boolean(arrow.strokeStyle && arrow.strokeStyle !== "solid");
  if (type === "class") return JSON.stringify([markOf(arrow.startArrowhead), markOf(arrow.endArrowhead), dashed]);
  if (type === "er") return JSON.stringify([cardinalityOf(arrow.startArrowhead), cardinalityOf(arrow.endArrowhead), dashed]);
  if (type === "state") return "";
  return JSON.stringify(linkStyleOf(arrow));
}

function linkStyleOf(arrow) {
  return {
    stroke: arrow.strokeStyle && arrow.strokeStyle !== "solid" ? "dotted" : (arrow.strokeWidth || 2) >= 4 ? "thick" : "normal",
    head: ARROWHEAD(arrow.endArrowhead),
    tail: ARROWHEAD(arrow.startArrowhead),
  };
}

const RESERVED = new Set(["end", "graph", "flowchart", "subgraph", "style", "class", "classDef", "click", "linkStyle", "direction", "default"]);

/** A Mermaid node ID made from a label, unique among `taken`. */
export function keyFor(label, taken) {
  let base = String(label || "")
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}]+/gu, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
  if (!base) base = "step";
  if (RESERVED.has(base) || RESERVED.has(base.toLowerCase())) base = `${base}_`;
  let key = base,
    n = 2;
  while (taken.has(key)) key = `${base}${n++}`;
  taken.add(key);
  return key;
}

/**
 * Reads a flowchart from the drawing. Shapes that are connected by arrows to
 * the diagram join it, as do arrows between its nodes. Returns
 * { model: { nodes, edges }, assign: Map elementId -> { key, role } } where
 * assign covers elements that need a (new) tag. Edge keys are provisional
 * (pair#n in drawing order); renumber them after the source is written.
 */
export function modelFromCanvas(elements, diagramId) {
  const live = elements.filter((e) => !e.isDeleted),
    byId = new Map(live.map((e) => [e.id, e]));
  const mine = live.filter((e) => diagramTag(e)?.diagramId === diagramId);
  const nodeByElement = new Map(),
    taken = new Set(),
    assign = new Map(),
    nodes = [];
  for (const e of mine) {
    const t = diagramTag(e);
    if (t.role === "node" && SHAPE_TYPES.has(e.type)) {
      nodeByElement.set(e.id, t.key);
      taken.add(t.key);
      // A shape without a label is a bare ID in the code, which Mermaid shows as the ID.
      nodes.push({ key: t.key, label: labelOf(e, byId) || t.key, shape: shapeOf(e), elementId: e.id });
    } else if (t.role === "group") taken.add(t.key);
  }
  const arrows = live.filter(
    (e) => e.type === "arrow" && (!diagramTag(e) || diagramTag(e).diagramId === diagramId),
  );
  const ends = (a) => [a.startBinding?.elementId, a.endBinding?.elementId];
  // Shapes joined to the diagram by arrows become nodes, transitively.
  for (let changed = true; changed; ) {
    changed = false;
    for (const a of arrows) {
      const [s, t] = ends(a);
      for (const [here, there] of [[s, t], [t, s]]) {
        if (!nodeByElement.has(here) || !there || nodeByElement.has(there)) continue;
        const shape = byId.get(there);
        if (!shape || !SHAPE_TYPES.has(shape.type) || diagramTag(shape)) continue;
        const label = labelOf(shape, byId);
        const key = keyFor(label, taken);
        nodeByElement.set(shape.id, key);
        nodes.push({ key, label: label || key, shape: shapeOf(shape), elementId: shape.id });
        assign.set(shape.id, { key, role: "node" });
        const bound = (shape.boundElements || []).find((b) => b.type === "text");
        if (bound) assign.set(bound.id, { key, role: "label" });
        changed = true;
      }
    }
  }
  const edges = [],
    counts = new Map();
  // Tagged links first, in their numbered order, then new ones as drawn.
  const ordered = arrows
    .map((a, i) => ({ a, i, n: Number(diagramTag(a)?.key?.split("#")[1]) || Infinity }))
    .sort((x, y) => x.n - y.n || x.i - y.i)
    .map((x) => x.a);
  for (const a of ordered) {
    const [s, t] = ends(a);
    const from = nodeByElement.get(s),
      to = nodeByElement.get(t);
    if (!from || !to) continue;
    const pair = `${from}->${to}`,
      n = (counts.get(pair) || 0) + 1;
    counts.set(pair, n);
    const key = `${pair}#${n}`;
    edges.push({ key, from, to, label: labelOf(a, byId), ...linkStyleOf(a), elementId: a.id });
    if (diagramTag(a)?.key !== key) {
      assign.set(a.id, { key, role: "edge" });
      const bound = (a.boundElements || []).find((b) => b.type === "text");
      if (bound) assign.set(bound.id, { key, role: "label" });
    }
  }
  // Labels added to tagged nodes after the fact need tags too.
  for (const n of nodes) {
    const shape = byId.get(n.elementId);
    const bound = (shape.boundElements || []).find((b) => b.type === "text");
    const text = bound && byId.get(bound.id);
    if (text && diagramTag(text)?.key !== n.key) assign.set(text.id, { key: n.key, role: "label" });
  }
  return { model: { nodes, edges }, assign };
}

const center = (e) => [e.x + (e.width || 0) / 2, e.y + (e.height || 0) / 2];

/** Where the segment from the centre of `e` towards (tx, ty) leaves its box, plus a gap. */
function boundaryPoint(e, tx, ty, gap = 6) {
  const [cx, cy] = center(e),
    dx = tx - cx,
    dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const hw = (e.width || 0) / 2 + gap,
    hh = (e.height || 0) / 2 + gap;
  let k;
  if (e.type === "ellipse") k = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
  else if (e.type === "diamond") k = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  else k = Math.min(Math.abs(hw / dx || Infinity), Math.abs(hh / dy || Infinity));
  return [cx + dx * k, cy + dy * k];
}

/**
 * An arrow between two shapes, bound to both: straight, or bowed `bend`
 * pixels to its left so arrows between the same two shapes don't overlap.
 */
export function routeArrow(arrow, from, to, bend = 0) {
  const [tx, ty] = center(to),
    [fx, fy] = center(from);
  const len = Math.hypot(tx - fx, ty - fy) || 1;
  // The bow's middle point; ends aim at it so they leave the shapes cleanly.
  const [mx, my] = [(fx + tx) / 2 + (-(ty - fy) / len) * bend, (fy + ty) / 2 + ((tx - fx) / len) * bend];
  const [x1, y1] = bend ? boundaryPoint(from, mx, my) : boundaryPoint(from, tx, ty),
    [x2, y2] = bend ? boundaryPoint(to, mx, my) : boundaryPoint(to, fx, fy);
  const points = bend
    ? [
        [0, 0],
        [mx - x1, my - y1],
        [x2 - x1, y2 - y1],
      ]
    : [
        [0, 0],
        [x2 - x1, y2 - y1],
      ];
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]);
  return {
    ...arrow,
    x: x1,
    y: y1,
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
    points,
    ...(bend ? { roundness: { type: 2 } } : {}),
    startBinding: { elementId: from.id, focus: 0, gap: 6 },
    endBinding: { elementId: to.id, focus: 0, gap: 6 },
  };
}

/** How far the nth arrow (from 0) between the same two shapes bows: 0, 40, -40, 80… */
export const bendFor = (n) => (n ? Math.ceil(n / 2) * 40 * (n % 2 ? 1 : -1) : 0);
const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

const STYLE_KEYS = ["strokeColor", "backgroundColor", "fillStyle", "strokeWidth", "strokeStyle", "roughness", "opacity"];

function bbox(list) {
  const xs = list.flatMap((e) => [e.x, e.x + (e.width || 0)]),
    ys = list.flatMap((e) => [e.y, e.y + (e.height || 0)]);
  return { x: Math.min(...xs), y: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
}

const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

/**
 * Merges `fresh` (elements just made from the diagram's code, tagged by key)
 * into `existing` (the diagram's current elements). Kept nodes, links and
 * subgraphs keep their elements, positions and styles, with labels and
 * arrowheads updated; changed shapes are swapped in place; new ones are
 * placed where the fresh layout puts them relative to the kept ones; removed
 * ones are deleted. `decorate(e)` adds host tags to new elements; `origin`
 * places a diagram that has nothing to keep. Returns the diagram's elements.
 */
export function mergeDiagram(existing, fresh, { decorate = (e) => e, origin = null, frameId, groupIds = [] } = {}) {
  // Sequence diagrams and mind maps are laid out from their code, not merged by position.
  const native = fresh.find((e) => diagramTag(e)?.role === "node")?.customData.scratchy.diagram.type;
  if (native === "sequence") return mergeSequence(existing, fresh, { decorate, origin, frameId, groupIds });
  if (native === "mindmap") return mergeMindmap(existing, fresh, { decorate, origin, frameId, groupIds });
  const live = existing.filter((e) => !e.isDeleted),
    exById = new Map(live.map((e) => [e.id, e])),
    frById = new Map(fresh.map((e) => [e.id, e]));
  const index = (list) => {
    const m = new Map();
    for (const e of list) {
      const t = diagramTag(e);
      if (t && t.role !== "label") m.set(`${t.role}:${t.key}`, e);
    }
    return m;
  };
  const exIndex = index(live),
    frIndex = index(fresh);
  const labelFor = (e, byId) => {
    const bound = (e?.boundElements || []).find((b) => b.type === "text");
    return bound ? byId.get(bound.id) : null;
  };
  // Offset that carries the fresh layout onto the kept nodes.
  const kept = [...frIndex.keys()].filter((k) => k.startsWith("node:") && exIndex.has(k));
  let dx = 0,
    dy = 0;
  if (kept.length) {
    dx = median(kept.map((k) => center(exIndex.get(k))[0] - center(frIndex.get(k))[0]));
    dy = median(kept.map((k) => center(exIndex.get(k))[1] - center(frIndex.get(k))[1]));
  } else if (fresh.length) {
    const fb = bbox(fresh),
      target = live.length ? bbox(live) : origin || { x: fb.x, y: fb.y };
    dx = target.x - fb.x;
    dy = target.y - fb.y;
  }
  const extra = { frameId: frameId ?? live[0]?.frameId ?? null };
  const out = new Map(),
    idMap = new Map(),
    resized = new Set();
  const place = (e) => decorate({ ...e, x: e.x + dx, y: e.y + dy, ...extra, groupIds: [...new Set([...(e.groupIds || []), ...groupIds])] });
  const keepTag = (old, fr) => withTag(old, { ...diagramTag(fr) });

  for (const [k, fr] of frIndex) {
    let ex = exIndex.get(k);
    const frLabel = labelFor(fr, frById);
    if (fr.type === "arrow") continue;
    if (ex && ex.type === fr.type) {
      let next = keepTag(ex, fr);
      const exLabel = labelFor(ex, exById);
      // A longer label grows the shape around its centre, as the new layout sized it.
      // Text set from the top (a class's members) keeps the top left and fits the height.
      const fromTop = frLabel?.verticalAlign === "top";
      if (frLabel && exLabel && (exLabel.originalText ?? exLabel.text) !== (frLabel.originalText ?? frLabel.text)) {
        const w = Math.max(ex.width, fr.width),
          h = fromTop ? fr.height : Math.max(ex.height, fr.height);
        if (w !== ex.width || h !== ex.height) {
          const [cx, cy] = center(ex);
          next = fromTop ? { ...next, width: w, height: h } : { ...next, width: w, height: h, x: cx - w / 2, y: cy - h / 2 };
          resized.add(ex.id);
        }
      }
      ex = next;
      out.set(ex.id, next);
      idMap.set(fr.id, ex.id);
      if (frLabel) {
        if (exLabel) {
          idMap.set(frLabel.id, exLabel.id);
          const text = frLabel.originalText ?? frLabel.text;
          const changed = (exLabel.originalText ?? exLabel.text) !== text;
          const w = changed ? frLabel.width : exLabel.width,
            h = changed ? frLabel.height : exLabel.height;
          const aligned = changed ? { textAlign: frLabel.textAlign, verticalAlign: frLabel.verticalAlign } : {};
          const top = (changed ? frLabel : exLabel).verticalAlign === "top";
          out.set(
            exLabel.id,
            keepTag(
              {
                ...exLabel,
                ...aligned,
                text: changed ? frLabel.text : exLabel.text,
                originalText: text,
                width: w,
                height: h,
                x: ex.type === "arrow" ? exLabel.x : top ? ex.x + (changed ? frLabel.x - fr.x : exLabel.x - ex.x) : ex.x + (ex.width - w) / 2,
                y: ex.type === "arrow" ? exLabel.y : top ? ex.y + (changed ? frLabel.y - fr.y : exLabel.y - ex.y) : ex.y + (ex.height - h) / 2,
              },
              frLabel,
            ),
          );
        } else {
          const label = place(frLabel);
          out.set(label.id, { ...label, x: ex.x + (ex.width - label.width) / 2, y: ex.y + (ex.height - label.height) / 2, containerId: ex.id });
        }
      } else if (exLabel) out.set(exLabel.id, { ...exLabel, isDeleted: true });
    } else if (ex) {
      // The shape changed: the new shape takes the old one's place, id and style.
      const [cx, cy] = center(ex);
      const style = Object.fromEntries(STYLE_KEYS.filter((s) => s in ex).map((s) => [s, ex[s]]));
      const next = withTag(
        {
          ...fr,
          ...style,
          id: ex.id,
          x: cx - fr.width / 2,
          y: cy - fr.height / 2,
          groupIds: ex.groupIds,
          frameId: ex.frameId,
          customData: { ...ex.customData },
          version: ex.version,
        },
        diagramTag(fr),
      );
      out.set(ex.id, next);
      idMap.set(fr.id, ex.id);
      const exLabel = labelFor(ex, exById);
      if (frLabel) {
        const id = exLabel?.id || frLabel.id;
        idMap.set(frLabel.id, id);
        out.set(id, {
          ...(exLabel ? keepTag(exLabel, frLabel) : place(frLabel)),
          text: frLabel.text,
          originalText: frLabel.originalText,
          width: frLabel.width,
          height: frLabel.height,
          x: cx - frLabel.width / 2,
          y: cy - frLabel.height / 2,
          containerId: ex.id,
          isDeleted: false,
        });
      } else if (exLabel) out.set(exLabel.id, { ...exLabel, isDeleted: true });
    } else {
      out.set(fr.id, place(fr));
      if (frLabel) out.set(frLabel.id, place(frLabel));
    }
  }
  // Removed nodes and subgraphs.
  for (const [k, ex] of exIndex) {
    if (ex.type === "arrow" || frIndex.has(k)) continue;
    out.set(ex.id, { ...ex, isDeleted: true });
    const l = labelFor(ex, exById);
    if (l) out.set(l.id, { ...l, isDeleted: true });
  }
  const finalShape = (id) => out.get(idMap.get(id) || id);
  // Links: kept ones keep their arrow, re-bound if needed; new ones are
  // routed, bowed when another arrow already joins the same two shapes.
  const between = new Map();
  const needsRoute = (ex, from, to) =>
    !ex ||
    ex.startBinding?.elementId !== from.id ||
    ex.endBinding?.elementId !== to.id ||
    resized.has(from.id) ||
    resized.has(to.id);
  for (const [k, fr] of frIndex) {
    if (fr.type !== "arrow") continue;
    const ex = exIndex.get(k),
      from = finalShape(fr.startBinding?.elementId),
      to = finalShape(fr.endBinding?.elementId);
    if (from && to && !needsRoute(ex, from, to)) {
      const pk = pairKey(from.id, to.id);
      between.set(pk, (between.get(pk) || 0) + 1);
    }
  }
  const nextBend = (from, to) => {
    const pk = pairKey(from.id, to.id),
      n = between.get(pk) || 0;
    between.set(pk, n + 1);
    return bendFor(n);
  };
  for (const [k, fr] of frIndex) {
    if (fr.type !== "arrow") continue;
    const ex = exIndex.get(k),
      from = finalShape(fr.startBinding?.elementId),
      to = finalShape(fr.endBinding?.elementId);
    if (!from || !to) continue;
    const frLabel = labelFor(fr, frById);
    const look = {
      strokeWidth: fr.strokeWidth,
      strokeStyle: fr.strokeStyle,
      startArrowhead: fr.startArrowhead,
      endArrowhead: fr.endArrowhead,
    };
    let arrow;
    if (ex) {
      const type = diagramTag(fr)?.type;
      arrow = keepTag({ ...ex, ...(linkMeaning(ex, type) === linkMeaning(fr, type) ? {} : look) }, fr);
      if (needsRoute(ex, from, to)) arrow = routeArrow(arrow, from, to, nextBend(from, to));
    } else arrow = routeArrow(place(fr), from, to, nextBend(from, to));
    out.set(arrow.id, arrow);
    idMap.set(fr.id, arrow.id);
    const exLabel = ex && labelFor(ex, exById);
    if (frLabel) {
      const id = exLabel?.id || frLabel.id;
      const base = exLabel ? keepTag(exLabel, frLabel) : place(frLabel);
      // The label sits on the bow's middle point, or halfway along a straight arrow.
      const mid = arrow.points.length === 3 ? arrow.points[1] : arrow.points.at(-1).map((v) => v / 2);
      const [mx, my] = [arrow.x + mid[0], arrow.y + mid[1]];
      out.set(id, {
        ...base,
        text: frLabel.text,
        originalText: frLabel.originalText,
        width: frLabel.width,
        height: frLabel.height,
        x: exLabel && (exLabel.originalText ?? exLabel.text) === frLabel.originalText ? exLabel.x : mx - frLabel.width / 2,
        y: exLabel && (exLabel.originalText ?? exLabel.text) === frLabel.originalText ? exLabel.y : my - frLabel.height / 2,
        containerId: arrow.id,
        isDeleted: false,
      });
    } else if (exLabel) out.set(exLabel.id, { ...exLabel, isDeleted: true });
  }
  for (const [k, ex] of exIndex) {
    if (ex.type !== "arrow" || frIndex.has(k)) continue;
    out.set(ex.id, { ...ex, isDeleted: true });
    const l = labelFor(ex, exById);
    if (l) out.set(l.id, { ...l, isDeleted: true });
  }
  // Static parts (diagram types drawn one way) are replaced as a whole.
  for (const e of live) if (!out.has(e.id) && diagramTag(e)?.role !== "label") out.set(e.id, { ...e, isDeleted: true });
  for (const e of fresh) {
    const t = diagramTag(e);
    if (out.has(idMap.get(e.id) || e.id)) continue;
    if (t?.role === "static" || t?.role === "decor" || !t) out.set(e.id, place(e));
  }
  for (const e of fresh)
    if (e.containerId && !idMap.has(e.id) && !out.has(e.id) && frById.has(e.containerId) && out.has(e.containerId))
      out.set(e.id, place(e));
  // Labels whose container went away.
  for (const e of live) if (!out.has(e.id)) out.set(e.id, { ...e, isDeleted: true });

  // Bound elements follow the final labels and bindings.
  const result = [...out.values()];
  const bound = new Map();
  for (const e of result) {
    if (e.isDeleted) continue;
    if (e.containerId) (bound.get(e.containerId) || bound.set(e.containerId, []).get(e.containerId)).push({ id: e.id, type: "text" });
    if (e.type === "arrow")
      for (const b of [e.startBinding, e.endBinding])
        if (b?.elementId) (bound.get(b.elementId) || bound.set(b.elementId, []).get(b.elementId)).push({ id: e.id, type: "arrow" });
  }
  return result.map((e) => {
    if (e.isDeleted || e.type === "text") return bump(e);
    const own = bound.get(e.id) || [];
    // Bindings from elements outside the diagram (a hand-drawn arrow to a node) stay.
    const other = (e.boundElements || []).filter((b) => !out.has(b.id) && !frById.has(b.id));
    return bump({ ...e, boundElements: own.length || other.length ? [...own, ...other] : null });
  });
}

/** Sets the source, rev and keys on a diagram's elements after its code changed. */
export function retag(elements, diagramId, { source, type, syntax = "mermaid", assign = new Map(), error = null }) {
  const rev = Math.max(0, ...elements.map((e) => diagramTag(e)?.rev ?? 0)) + 1;
  return elements.map((e) => {
    const t = diagramTag(e),
      a = assign.get(e.id);
    if (!a && t?.diagramId !== diagramId) return e;
    const shapeTag = a?.role === "node" ? { shape: shapeOf(e), elementType: e.type } : {};
    return bump(
      withTag(e, {
        ...t,
        ...shapeTag,
        diagramId,
        syntax,
        type: type ?? t?.type,
        ...(a || {}),
        source,
        rev,
        error,
      }),
    );
  });
}
