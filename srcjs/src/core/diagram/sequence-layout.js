// Drawing a sequence diagram with native shapes. layoutSequence() turns a
// parsed diagram into Excalidraw element skeletons: a box and a dashed
// lifeline per participant, an arrow per message, notes, frames for blocks
// such as loop and alt, activation bars and autonumber badges. Positions come
// only from the order of things, so after a drag the whole diagram can be laid
// out again. mergeSequence() lays a fresh drawing over the old one by key,
// keeping element ids and the colours the user chose.
import { diagramTag } from "./canvas.js";
import { arrowStyle } from "./sequence.js";

const INK = "#1e1e1e",
  MUTED = "#868e96",
  FRAME = "#495057";
const GAP = 50,
  LOOP = 50,
  PAD = 16;

const randomId = () => (crypto.randomUUID?.() || `${Date.now()}${Math.random()}`).replace(/[^\w]/g, "").slice(0, 20);

/**
 * Lays out `model` (from parseSequence). `measure(text, fontSize)` gives
 * { width, height } of a text. Returns { skeleton, meta } where skeleton is
 * for convertToExcalidrawElements and meta maps each id to its tag
 * { key, role, shape? }.
 */
export function layoutSequence(model, { measure, fontSize = 20, newId = randomId } = {}) {
  const small = Math.round(fontSize * 0.8),
    tiny = Math.round(fontSize * 0.7);
  const size = (text, fs) => (text ? measure(text, fs) : { width: 0, height: Math.round(fs * 1.25) });
  const P = model.participants.map((p) => {
    const t = size(p.label, fontSize);
    return { ...p, w: Math.max(150, t.width + 40), th: t.height };
  });
  const H = Math.max(64, ...P.map((p) => p.th + 28));
  const index = new Map(P.map((p, i) => [p.key, i]));
  const cx = [];
  P.forEach((p, i) => (cx[i] = i ? cx[i - 1] + P[i - 1].w / 2 + p.w / 2 + GAP : p.w / 2));
  const push = (a, b, need) => {
    const have = cx[b] - cx[a];
    if (have < need) for (let k = b; k < cx.length; k++) cx[k] += need - have;
  };
  const textSize = new Map();
  for (const it of model.items) {
    if (it.kind === "message") {
      const t = size(it.text, small);
      textSize.set(it, t);
      const a = index.get(it.from),
        b = index.get(it.to);
      if (a === b) {
        if (a + 1 < P.length) push(a, a + 1, LOOP + t.width / 2 + 30);
      } else push(Math.min(a, b), Math.max(a, b), t.width + 60);
    } else if (it.kind === "note") {
      const t = size(it.text, small);
      const w = Math.max(110, t.width + 28);
      textSize.set(it, { ...t, w, h: t.height + 20 });
      const a = index.get(it.over[0]),
        b = index.get(it.over.at(-1));
      if (it.side === "right of" && a + 1 < P.length) push(a, a + 1, w + 30 + P[a + 1].w / 2 - 40);
      if (it.side === "left of" && a > 0) push(a - 1, a, w + 30 + P[a - 1].w / 2 - 40);
      if (it.side === "over" && a !== b) push(Math.min(a, b), Math.max(a, b), w - 60);
    }
  }

  const top = 0;
  const layers = { back: [], frames: [], lives: [], bars: [], heads: [], notes: [], arrows: [], badges: [], texts: [] };
  const meta = new Map();
  const add = (layer, skeleton, tag) => {
    const id = skeleton.id || newId();
    layers[layer].push({ ...skeleton, id });
    if (tag) meta.set(id, tag);
    return id;
  };
  const textOf = (text, x, y, fs, color = INK) => ({ type: "text", x, y, text, fontSize: fs, strokeColor: color });

  // Rows, top to bottom.
  let y = top + H + 30;
  const active = new Map(),
    spans = [];
  const level = (k) => (active.get(k) || []).length;
  const frames = [];
  let numbering = null;
  const extend = (lo, hi) => {
    const f = frames.at(-1);
    if (f) {
      f.lo = Math.min(f.lo, lo);
      f.hi = Math.max(f.hi, hi);
    }
  };
  for (const f of model.flow) {
    if (f.kind === "autonumber") {
      numbering = f.off ? null : { n: f.start ?? 1, step: f.step ?? 1 };
    } else if (f.kind === "activate") {
      const list = active.get(f.who) || [];
      list.push({ start: y });
      active.set(f.who, list);
    } else if (f.kind === "deactivate") {
      const list = active.get(f.who) || [];
      const s = list.pop();
      if (s) spans.push({ key: f.who, start: s.start, end: y, level: list.length + 1 });
    } else if (f.kind === "message") {
      const t = textSize.get(f);
      const a = index.get(f.from),
        b = index.get(f.to);
      const self = a === b;
      // A message to itself is a loop tall enough to show its line around the label.
      const loopH = Math.max(40, t.height + 24);
      const row = self ? loopH + 26 : Math.max(t.height, 18) + 26;
      const ay = self ? y + 12 : y + row / 2;
      const dir = self ? 1 : Math.sign(cx[b] - cx[a]);
      const x1 = cx[a] + dir * 5 * level(f.from);
      if (f.act === "+") {
        const list = active.get(f.to) || [];
        list.push({ start: ay });
        active.set(f.to, list);
      }
      const x2 = self ? x1 : cx[b] - dir * 5 * level(f.to);
      const style = arrowStyle(f.arrow);
      const points = self
        ? [[0, 0], [LOOP, 0], [LOOP, loopH], [0, loopH]]
        : [[0, 0], [x2 - x1, 0]];
      add(
        "arrows",
        {
          type: "arrow",
          x: x1,
          y: ay,
          points,
          ...style,
          strokeColor: INK,
          strokeWidth: 2,
          roundness: null,
          ...(f.text ? { label: { text: f.text, fontSize: small } } : {}),
        },
        { key: f.key, role: "edge" },
      );
      if (numbering) {
        add(
          "badges",
          {
            type: "ellipse",
            x: x1 - 12,
            y: ay - 12,
            width: 24,
            height: 24,
            strokeColor: INK,
            backgroundColor: INK,
            fillStyle: "solid",
            strokeWidth: 1,
            label: { text: String(numbering.n), fontSize: 12, strokeColor: "#ffffff" },
          },
          { key: `num:${f.key}`, role: "decor" },
        );
        numbering.n += numbering.step;
      }
      if (f.act === "-") {
        const list = active.get(f.from) || [];
        const s = list.pop();
        if (s) spans.push({ key: f.from, start: s.start, end: ay, level: list.length + 1 });
      }
      extend(Math.min(x1, x2), self ? x1 + LOOP + t.width / 2 + 8 : Math.max(x1, x2));
      y += row;
    } else if (f.kind === "note") {
      const t = textSize.get(f);
      const a = index.get(f.over[0]),
        b = index.get(f.over.at(-1));
      let x, w = t.w;
      if (f.side === "right of") x = cx[a] + 15;
      else if (f.side === "left of") x = cx[a] - 15 - w;
      else if (a === b) x = cx[a] - w / 2;
      else {
        const lo = Math.min(cx[a], cx[b]) - 30,
          hi = Math.max(cx[a], cx[b]) + 30;
        w = Math.max(w, hi - lo);
        x = (lo + hi) / 2 - w / 2;
      }
      add(
        "notes",
        {
          type: "rectangle",
          x,
          y: y + 6,
          width: w,
          height: t.h,
          strokeColor: "#f08c00",
          backgroundColor: "#fff3bf",
          fillStyle: "solid",
          strokeWidth: 1,
          roundness: null,
          label: { text: f.text, fontSize: small },
        },
        { key: f.key, role: "note" },
      );
      extend(x, x + w);
      y += t.h + 18;
    } else if (f.kind === "open") {
      const label = f.word === "rect" ? "" : `${f.word}${f.label ? `  [${f.label}]` : ""}`;
      frames.push({ ...f, top: y, lo: Infinity, hi: -Infinity, dividers: [], text: label, tw: label ? size(label, tiny).width : 0 });
      y += f.word === "rect" ? 12 : 34;
    } else if (f.kind === "divider") {
      const fr = frames.at(-1);
      fr.dividers.push({ ...f, y: y + 4, text: f.label ? `[${f.label}]` : "" });
      y += 32;
    } else if (f.kind === "close") {
      const fr = frames.pop();
      y += 10;
      if (!Number.isFinite(fr.lo)) {
        fr.lo = (cx[0] ?? 0) - 60;
        fr.hi = (cx[0] ?? 0) + 60;
      }
      const left = fr.lo - PAD,
        right = Math.max(fr.hi + PAD, left + fr.tw + 24);
      const isRect = fr.word === "rect";
      add(
        isRect ? "back" : "frames",
        {
          type: "rectangle",
          x: left,
          y: fr.top,
          width: right - left,
          height: y - fr.top,
          strokeColor: isRect ? "transparent" : FRAME,
          backgroundColor: isRect ? fr.label || "#e7f5ff" : "transparent",
          fillStyle: "solid",
          strokeWidth: 1,
          roundness: null,
          ...(isRect ? { opacity: 60 } : {}),
        },
        { key: fr.key, role: "group" },
      );
      if (fr.text) add("texts", textOf(fr.text, left + 8, fr.top + 6, tiny, FRAME), { key: `title:${fr.key}`, role: "decor" });
      for (const d of fr.dividers) {
        add(
          "frames",
          {
            type: "line",
            x: left,
            y: d.y,
            points: [[0, 0], [right - left, 0]],
            strokeColor: FRAME,
            strokeStyle: "dashed",
            strokeWidth: 1,
          },
          { key: d.key, role: "divider" },
        );
        if (d.text) add("texts", textOf(d.text, left + 8, d.y + 4, tiny, FRAME), { key: `title:${d.key}`, role: "decor" });
      }
      const parent = frames.at(-1);
      if (parent) {
        parent.lo = Math.min(parent.lo, left);
        parent.hi = Math.max(parent.hi, right);
      }
      y += 14;
    }
  }
  const bottom = y + 10;
  for (const [key, list] of active) list.forEach((s, i) => spans.push({ key, start: s.start, end: bottom, level: i + 1 }));
  spans.forEach((s, i) => {
    const x = cx[index.get(s.key)] - 5 + (s.level - 1) * 5;
    add(
      "bars",
      {
        type: "rectangle",
        x,
        y: s.start,
        width: 10,
        height: Math.max(12, s.end - s.start),
        strokeColor: MUTED,
        backgroundColor: "#e9ecef",
        fillStyle: "solid",
        strokeWidth: 1,
        roundness: null,
      },
      { key: `act:${s.key}#${i + 1}`, role: "decor" },
    );
  });

  P.forEach((p, i) => {
    const actor = p.kind === "actor";
    add(
      "heads",
      {
        type: actor ? "ellipse" : "rectangle",
        x: cx[i] - p.w / 2,
        y: top,
        width: p.w,
        height: H,
        strokeColor: INK,
        backgroundColor: actor ? "#ebfbee" : "#e7f5ff",
        fillStyle: "solid",
        strokeWidth: 2,
        roundness: actor ? null : { type: 3 },
        label: { text: p.label, fontSize },
      },
      { key: p.key, role: "node", shape: p.kind, elementType: actor ? "ellipse" : "rectangle" },
    );
    add(
      "lives",
      {
        type: "line",
        x: cx[i],
        y: top + H,
        points: [[0, 0], [0, bottom - top - H]],
        strokeColor: MUTED,
        strokeStyle: "dashed",
        strokeWidth: 1,
      },
      { key: `life:${p.key}`, role: "decor" },
    );
  });

  let left = Math.min(...P.map((p, i) => cx[i] - p.w / 2)),
    right = Math.max(...P.map((p, i) => cx[i] + p.w / 2));
  let roof = top;
  model.boxes.forEach((box) => {
    const members = box.members.map((k) => index.get(k)).filter((i) => i !== undefined);
    if (!members.length) return;
    const lo = Math.min(...members.map((i) => cx[i] - P[i].w / 2)) - 12,
      hi = Math.max(...members.map((i) => cx[i] + P[i].w / 2)) + 12;
    const lift = box.label ? 30 : 12;
    add(
      "back",
      {
        type: "rectangle",
        x: lo,
        y: top - lift,
        width: hi - lo,
        height: bottom - top + lift + 12,
        strokeColor: "#adb5bd",
        backgroundColor: box.color && box.color !== "transparent" ? box.color : "transparent",
        fillStyle: "solid",
        strokeWidth: 1,
        roundness: null,
        opacity: 30,
      },
      { key: box.key, role: "decor" },
    );
    if (box.label) add("texts", textOf(box.label, lo + 8, top - lift + 4, tiny, FRAME), { key: `title:${box.key}`, role: "decor" });
    roof = Math.min(roof, top - lift);
    left = Math.min(left, lo);
    right = Math.max(right, hi);
  });
  if (model.title) {
    const t = size(model.title, fontSize);
    add("texts", textOf(model.title, (left + right) / 2 - t.width / 2, roof - t.height - 16, fontSize), { key: "title", role: "decor" });
  }
  // Back to front.
  const skeleton = [
    ...layers.back,
    ...layers.frames,
    ...layers.lives,
    ...layers.bars,
    ...layers.heads,
    ...layers.notes,
    ...layers.arrows,
    ...layers.badges,
    ...layers.texts,
  ];
  return { skeleton, meta };
}

const STYLE_KEYS = ["strokeColor", "backgroundColor", "fillStyle", "strokeWidth", "roughness", "opacity"];
const bump = (e) => ({
  ...e,
  version: (e.version || 1) + 1,
  versionNonce: Math.floor(Math.random() * 2 ** 31),
  updated: Date.now(),
});
const pick = (e, keys) => Object.fromEntries(keys.filter((k) => k in e).map((k) => [k, e[k]]));

/**
 * Lays `fresh` (a sequence diagram just drawn from its code) over `existing`
 * (its elements now). Every part takes its place from the fresh layout,
 * moved so the participant row stays where it was; parts that were there
 * before keep their ids, colours and anything else the user set.
 */
export function mergeSequence(existing, fresh, { decorate = (e) => e, origin = null, frameId, groupIds = [] } = {}) {
  const live = existing.filter((e) => !e.isDeleted),
    exById = new Map(live.map((e) => [e.id, e]));
  const keyOf = (e) => {
    const t = diagramTag(e);
    return t && t.role !== "label" && !e.containerId ? `${t.role}:${t.key}` : null;
  };
  const exIndex = new Map();
  for (const e of live) {
    const k = keyOf(e);
    if (k) exIndex.set(k, e);
  }
  // The lifelines stay put when a participant's box is dragged, so they hold the diagram in place.
  const lives = (list) => list.filter((e) => e.type === "line" && diagramTag(e)?.key?.startsWith("life:"));
  const heads = (list) => list.filter((e) => diagramTag(e)?.role === "node");
  const corner = (list) => (list.length ? { x: Math.min(...list.map((e) => e.x)), y: Math.min(...list.map((e) => e.y)) } : null);
  const anchor = lives(live).length && lives(fresh).length ? lives : heads;
  const from = corner(anchor(fresh)) || corner(fresh) || { x: 0, y: 0 },
    to = corner(anchor(live)) || corner(live) || origin || from;
  const dx = to.x - from.x,
    dy = to.y - from.y;
  const host = { frameId: frameId ?? live[0]?.frameId ?? null };
  const place = (e) => decorate({ ...e, x: e.x + dx, y: e.y + dy, ...host, groupIds: [...new Set([...(e.groupIds || []), ...groupIds])] });
  const out = [],
    idMap = new Map(),
    used = new Set();
  const adopt = (ex, fr, keys) =>
    bump({
      ...fr,
      ...pick(ex, keys),
      id: ex.id,
      x: fr.x + dx,
      y: fr.y + dy,
      groupIds: ex.groupIds,
      frameId: ex.frameId,
      link: ex.link ?? null,
      locked: ex.locked,
      version: ex.version,
      customData: { ...ex.customData, scratchy: { ...ex.customData?.scratchy, diagram: diagramTag(fr) } },
    });
  for (const fr of fresh) {
    if (fr.containerId) continue;
    const k = keyOf(fr),
      ex = k && exIndex.get(k);
    if (ex && ex.type === fr.type && !used.has(ex.id)) {
      used.add(ex.id);
      idMap.set(fr.id, ex.id);
      // An arrow's dashes and heads say what kind of message it is, so they come from the code.
      const keys = fr.type === "text" ? ["strokeColor"] : STYLE_KEYS.filter((s) => !(fr.type === "arrow" && s === "strokeStyle"));
      out.push(adopt(ex, fr, keys));
    } else out.push(place(fr));
  }
  const boundText = (e) => {
    const b = (e?.boundElements || []).find((x) => x.type === "text");
    return b ? exById.get(b.id) : null;
  };
  for (const fr of fresh) {
    if (!fr.containerId) continue;
    const cid = idMap.get(fr.containerId) || fr.containerId;
    const exLabel = idMap.has(fr.containerId) ? boundText(exById.get(cid)) : null;
    if (exLabel && !used.has(exLabel.id)) {
      used.add(exLabel.id);
      out.push({ ...adopt(exLabel, fr, ["strokeColor"]), containerId: cid });
    } else out.push({ ...place(fr), containerId: cid });
  }
  for (const e of live) if (!used.has(e.id)) out.push(bump({ ...e, isDeleted: true }));
  const finalIds = new Set(out.map((e) => e.id));
  const bound = new Map();
  for (const e of out) if (!e.isDeleted && e.containerId) (bound.get(e.containerId) || bound.set(e.containerId, []).get(e.containerId)).push({ id: e.id, type: "text" });
  return out.map((e) => {
    if (e.isDeleted || e.type === "text") return e;
    const own = bound.get(e.id) || [];
    // Arrows drawn by hand to a participant stay bound to it.
    const other = (exById.get(e.id)?.boundElements || []).filter((b) => b.type !== "text" && !finalIds.has(b.id));
    return { ...e, boundElements: own.length || other.length ? [...own, ...other] : null };
  });
}
