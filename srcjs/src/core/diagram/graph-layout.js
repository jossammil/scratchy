// A small layered layout for diagrams drawn as boxes and arrows (class, ER
// and state diagrams): nodes go in ranks along the flow, are ordered within
// a rank to cut crossings, then are pulled towards their neighbours. Links
// that skip ranks get waypoints, so they bend round the boxes between.
// Pure and dependency-free; good for the tens of nodes people draw by hand.

/**
 * Lays out `nodes` ([{ key, w, h }]) joined by `edges` ([{ from, to }]),
 * flowing `dir` (TB, BT, LR or RL). Returns { pos: Map key -> { x, y }
 * (top left), waypoints: edge index -> [[x, y]…] } with the drawing's top
 * left at 0, 0.
 */
export function layered(nodes, edges, { dir = "TB", rankGap = 90, nodeGap = 60 } = {}) {
  const across = dir === "LR" || dir === "RL";
  // Work top to bottom; a sideways diagram swaps each box's width and height.
  const size = new Map(nodes.map((n) => [n.key, across ? { w: n.h, h: n.w } : { w: n.w, h: n.h }]));
  const keys = nodes.map((n) => n.key);
  const index = new Map(keys.map((k, i) => [k, i]));
  const links = edges
    .map((e, i) => ({ ...e, i }))
    .filter((e) => e.from !== e.to && index.has(e.from) && index.has(e.to));

  // Break cycles: a link back to a node still being visited is turned round.
  const out = new Map(keys.map((k) => [k, []]));
  for (const e of links) out.get(e.from).push(e);
  const state = new Map(),
    reversed = new Set();
  const visit = (k) => {
    state.set(k, 1);
    for (const e of out.get(k)) {
      const s = state.get(e.to);
      if (s === 1) reversed.add(e.i);
      else if (!s) visit(e.to);
    }
    state.set(k, 2);
  };
  for (const k of keys) if (!state.get(k)) visit(k);
  const dag = links.map((e) => (reversed.has(e.i) ? { ...e, from: e.to, to: e.from, back: true } : e));

  // Ranks by longest path, then sources pulled down next to what they feed.
  const preds = new Map(keys.map((k) => [k, []])),
    succs = new Map(keys.map((k) => [k, []]));
  for (const e of dag) {
    preds.get(e.to).push(e.from);
    succs.get(e.from).push(e.to);
  }
  const rank = new Map();
  const rankOf = (k) => {
    if (rank.has(k)) return rank.get(k);
    rank.set(k, 0);
    const r = preds.get(k).length ? Math.max(...preds.get(k).map((p) => rankOf(p) + 1)) : 0;
    rank.set(k, r);
    return r;
  };
  for (const k of keys) rankOf(k);
  for (const k of keys)
    if (!preds.get(k).length && succs.get(k).length) rank.set(k, Math.min(...succs.get(k).map((s) => rank.get(s))) - 1);
  const low = Math.min(0, ...rank.values());
  for (const k of keys) rank.set(k, rank.get(k) - low);

  // Links that skip ranks pass through dummy nodes, one per rank between.
  const layerCount = Math.max(0, ...rank.values()) + 1;
  const layers = Array.from({ length: layerCount }, () => []);
  const chains = new Map(); // edge index -> keys from start to end
  const down = new Map(), // key -> keys in the next rank
    up = new Map();
  const join = (a, b) => {
    (down.get(a) || down.set(a, []).get(a)).push(b);
    (up.get(b) || up.set(b, []).get(b)).push(a);
  };
  for (const e of dag) {
    const chain = [e.from];
    for (let r = rank.get(e.from) + 1; r < rank.get(e.to); r++) {
      const d = `\u0000${e.i}:${r}`;
      size.set(d, { w: 0, h: 0 });
      rank.set(d, r);
      chain.push(d);
    }
    chain.push(e.to);
    for (let j = 1; j < chain.length; j++) join(chain[j - 1], chain[j]);
    chains.set(e.i, e.back ? [...chain].reverse() : chain);
  }

  // First order: depth first from each node in the order the code gives them.
  const seen = new Set();
  const place = (k) => {
    if (seen.has(k)) return;
    seen.add(k);
    layers[rank.get(k)].push(k);
    for (const n of down.get(k) || []) place(n);
  };
  for (const k of keys) place(k);
  for (const k of rank.keys()) if (!seen.has(k)) place(k);

  const posIn = new Map();
  const remember = () => layers.forEach((l) => l.forEach((k, i) => posIn.set(k, i)));
  remember();
  const crossings = () => {
    let n = 0;
    for (let r = 0; r + 1 < layers.length; r++) {
      const pairs = [];
      for (const a of layers[r]) for (const b of down.get(a) || []) pairs.push([posIn.get(a), posIn.get(b)]);
      for (let i = 0; i < pairs.length; i++)
        for (let j = i + 1; j < pairs.length; j++)
          if ((pairs[i][0] - pairs[j][0]) * (pairs[i][1] - pairs[j][1]) < 0) n++;
    }
    return n;
  };
  let best = layers.map((l) => [...l]),
    bestCross = crossings();
  for (let sweep = 0; sweep < 8 && bestCross; sweep++) {
    const goingDown = sweep % 2 === 0;
    const order = goingDown ? layers.map((_, r) => r).slice(1) : layers.map((_, r) => r).reverse().slice(1);
    for (const r of order) {
      const near = goingDown ? up : down;
      const bary = new Map(
        layers[r].map((k, i) => {
          const ns = near.get(k) || [];
          return [k, ns.length ? ns.reduce((s, n) => s + posIn.get(n), 0) / ns.length : i];
        }),
      );
      layers[r].sort((a, b) => bary.get(a) - bary.get(b) || posIn.get(a) - posIn.get(b));
      layers[r].forEach((k, i) => posIn.set(k, i));
    }
    const c = crossings();
    if (c < bestCross) {
      bestCross = c;
      best = layers.map((l) => [...l]);
    }
  }
  layers.splice(0, layers.length, ...best);
  remember();

  // Across: pack each rank, then pull nodes towards their neighbours' centres.
  const cx = new Map();
  const gapFor = (a, b) => (a.startsWith("\u0000") || b.startsWith("\u0000") ? nodeGap / 3 : nodeGap);
  for (const l of layers) {
    let x = 0;
    for (const k of l) {
      cx.set(k, x + size.get(k).w / 2);
      x += size.get(k).w + nodeGap;
    }
  }
  const settle = (l, want) => {
    // Pool adjacent blocks that overlap: each block sits at the mean of what its nodes want.
    const blocks = [];
    for (const k of l) {
      const w = size.get(k).w;
      let b = { keys: [k], widths: [w], offs: [0], span: w, sum: want.get(k) - w / 2, n: 1 };
      b.at = b.sum / b.n;
      while (blocks.length) {
        const p = blocks.at(-1),
          gap = gapFor(p.keys.at(-1), k);
        if (p.at + p.span + gap <= b.at) break;
        blocks.pop();
        const shift = p.span + gap;
        b = {
          keys: [...p.keys, ...b.keys],
          widths: [...p.widths, ...b.widths],
          offs: [...p.offs, ...b.offs.map((o) => o + shift)],
          span: shift + b.span,
          sum: p.sum + b.sum - shift * b.n,
          n: p.n + b.n,
        };
        b.at = b.sum / b.n;
      }
      blocks.push(b);
    }
    for (const b of blocks) b.keys.forEach((k, i) => cx.set(k, b.at + b.offs[i] + b.widths[i] / 2));
  };
  for (let pass = 0; pass < 6; pass++) {
    const goingDown = pass % 2 === 0;
    const order = goingDown ? layers.map((_, r) => r) : layers.map((_, r) => r).reverse();
    for (const r of order) {
      const want = new Map();
      for (const k of layers[r]) {
        const ns = [...(up.get(k) || []), ...(down.get(k) || [])];
        want.set(k, ns.length ? ns.reduce((s, n) => s + cx.get(n), 0) / ns.length : cx.get(k));
      }
      settle(layers[r], want);
    }
  }

  // Along: each rank as deep as its deepest box, boxes centred in it.
  const cy = new Map();
  let y = 0;
  for (const l of layers) {
    const depth = Math.max(0, ...l.map((k) => size.get(k).h));
    for (const k of l) cy.set(k, y + depth / 2);
    y += depth + rankGap;
  }

  const minX = Math.min(...[...cx].map(([k, v]) => v - size.get(k).w / 2)),
    minY = Math.min(...[...cy].map(([k, v]) => v - size.get(k).h / 2));
  const span = Math.max(...[...cx].map(([k, v]) => v + size.get(k).w / 2)) - minX,
    depth = y - rankGap - minY;
  // Back to the diagram's own direction.
  const at = (k) => {
    let a = cx.get(k) - minX,
      b = cy.get(k) - minY;
    if (dir === "BT" || dir === "RL") b = depth - b;
    return across ? [b, a] : [a, b];
  };
  const pos = new Map(
    nodes.map((n) => {
      const [x, y] = at(n.key);
      return [n.key, { x: x - n.w / 2, y: y - n.h / 2 }];
    }),
  );
  const waypoints = new Map();
  for (const [i, chain] of chains) if (chain.length > 2) waypoints.set(i, chain.slice(1, -1).map(at));
  return { pos, waypoints, width: across ? depth : span, height: across ? span : depth };
}

const centre = (b) => [b.x + b.w / 2, b.y + b.h / 2];

/** Where the line from the centre of box `b` towards (tx, ty) leaves it, plus a gap. */
export function edgePoint(b, tx, ty, type = "rectangle", gap = 4) {
  const [cx, cy] = centre(b),
    dx = tx - cx,
    dy = ty - cy;
  if (!dx && !dy) return [cx, cy];
  const hw = b.w / 2 + gap,
    hh = b.h / 2 + gap;
  let k;
  if (type === "ellipse") k = 1 / Math.sqrt((dx * dx) / (hw * hw) + (dy * dy) / (hh * hh));
  else if (type === "diamond") k = 1 / (Math.abs(dx) / hw + Math.abs(dy) / hh);
  else k = Math.min(Math.abs(hw / dx || Infinity), Math.abs(hh / dy || Infinity));
  return [cx + dx * k, cy + dy * k];
}

/**
 * The points of an arrow from box `a` to box `b` through `via`, bowed `bend`
 * pixels to its left when there are no waypoints; a loop when a is b.
 * Returns { x, y, points } with points relative to x, y.
 */
export function arrowPath(a, b, { via = [], bend = 0, typeA, typeB } = {}) {
  let pts;
  if (a === b) {
    const r = a.x + a.w,
      t = a.y;
    pts = [
      [r - Math.min(30, a.w / 4), t - 4],
      [r + 26, t - 34],
      [r + 4, t + Math.min(30, a.h / 3)],
    ];
  } else {
    const [ax, ay] = centre(a),
      [bx, by] = centre(b);
    let mid = via;
    if (!mid.length && bend) {
      const len = Math.hypot(bx - ax, by - ay) || 1;
      mid = [[(ax + bx) / 2 + (-(by - ay) / len) * bend, (ay + by) / 2 + ((bx - ax) / len) * bend]];
    }
    const first = mid[0] || [bx, by],
      last = mid.at(-1) || [ax, ay];
    pts = [edgePoint(a, ...first, typeA), ...mid, edgePoint(b, ...last, typeB)];
  }
  const [x, y] = pts[0];
  return { x, y, points: pts.map(([px, py]) => [px - x, py - y]) };
}
