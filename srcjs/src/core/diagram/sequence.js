// Mermaid sequence diagrams as data, for two-way editing. parseSequence()
// reads the code line by line into participants and an ordered list of items
// (messages, notes, and the opening, dividing and closing lines of blocks such
// as loop and alt). Anything it can't read is an UnsupportedEdit, and the
// diagram is then drawn one way, as before. sequenceFromCanvas() reads the
// drawing back: participants in order of x, items in order of y.
// patchSequence() writes that order to the code by moving whole lines, so
// comments and activations travel with the message above them.
import { diagramTag } from "./canvas.js";
import { UnsupportedEdit } from "./flowchart.js";

const ID = "[\\p{L}\\p{N}_.]+(?:-[\\p{L}\\p{N}_.]+)*";
const ARROWS = ["<<-->>", "<<->>", "-->>", "->>", "--x", "-x", "--)", "-)", "-->", "->"];
const ARROW = ARROWS.map((a) => a.replace(/[()]/g, "\\$&")).join("|");
const MESSAGE = new RegExp(`^(\\s*)(${ID})\\s*(${ARROW})\\s*([+-]?)\\s*(${ID})\\s*:(.*)$`, "u");
const DECLARE = new RegExp(`^(\\s*)(participant|actor)\\s+(${ID})(?:\\s+as\\s+(.*?))?\\s*$`, "u");
const NOTE = new RegExp(`^(\\s*)(note)\\s+(left\\s+of|right\\s+of|over)\\s+(${ID})(?:\\s*,\\s*(${ID}))?\\s*:(.*)$`, "iu");
const ACTIVATE = new RegExp(`^\\s*(activate|deactivate)\\s+(${ID})\\s*$`, "u");
const OPEN = /^(\s*)(loop|alt|opt|par_over|par|critical|break|rect)(?:\s+(.*?))?\s*$/;
const DIVIDE = /^(\s*)(else|and|option)(?:\s+(.*?))?\s*$/;
const DIVIDERS = { alt: "else", par: "and", par_over: "and", critical: "option" };
const END = /^\s*end\s*$/;
const BOX = /^(\s*)box(?:\s+(.*?))?\s*$/;
const AUTONUMBER = /^\s*autonumber(?:\s+(off|\d+)(?:\s+(\d+))?)?\s*$/;
const TITLE = /^\s*title(?:\s*:\s*|\s+)(.*?)\s*$/;
const ACC = /^\s*acc(?:Title|Descr)\s*:/;

const NAMED = { quot: '"', amp: "&", lt: "<", gt: ">", nbsp: " " };
export const decodeText = (s) =>
  String(s)
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/#([a-z]+);/gi, (m, name) => NAMED[name.toLowerCase()] ?? m);
/** Text as Mermaid sequence source: # and ; are entities, line breaks <br>. */
export const encodeText = (s) =>
  String(s)
    .replace(/[#;]/g, (c) => (c === "#" ? "#35;" : "#59;"))
    .replace(/\r?\n/g, "<br>");

// Simple colour test for `box` lines: the first word is a colour if the browser says so.
const COLOR_WORDS = new Set(["aqua", "black", "blue", "fuchsia", "gray", "grey", "green", "lime", "maroon", "navy", "olive", "orange", "purple", "red", "silver", "teal", "white", "yellow", "transparent", "lightblue", "lightgreen", "lightgrey", "lightgray", "pink", "beige", "lavender", "khaki", "gold", "coral", "salmon", "tan", "wheat", "ivory", "azure"]);
function isColor(word) {
  if (/^(rgba?|hsla?)\(/i.test(word) || /^#[0-9a-f]{3,8}$/i.test(word)) return true;
  if (typeof CSS !== "undefined" && CSS.supports) return CSS.supports("color", word) && !/^(inherit|initial|unset|currentcolor)$/i.test(word);
  return COLOR_WORDS.has(word.toLowerCase());
}
function readBox(rest) {
  const text = (rest || "").trim();
  const m = text.match(/^(rgba?\([^)]*\)|hsla?\([^)]*\)|\S+)(?:\s+(.*))?$/i);
  if (m && isColor(m[1])) return { color: m[1], label: decodeText(m[2] || "") };
  return { color: null, label: decodeText(text) };
}

/**
 * Reads a sequence diagram. Returns { participants, items, flow, boxes, title,
 * lines }: participants are { key, label, kind, decl, box } in drawing order;
 * items are the parts that have a place on the time axis, each
 * { kind: message|note|open|divider|close, key, line, depth, … }; flow is
 * items plus autonumber and activate/deactivate lines, in line order.
 * Throws UnsupportedEdit for code it can't read.
 */
export function parseSequence(source) {
  const lines = String(source).split("\n");
  const participants = new Map(),
    items = [],
    flow = [],
    boxes = [],
    stack = [],
    pairs = new Map(),
    notes = new Map(),
    active = new Map();
  let header = -1,
    blocks = 0,
    title = null,
    inBox = null;
  const mention = (key) => {
    if (!participants.has(key))
      participants.set(key, { key, label: key, kind: "participant", kindWord: null, decl: null, box: null });
    return participants.get(key);
  };
  const depth = () => stack.filter((s) => s.type === "block").length;
  lines.forEach((line, li) => {
    const code = line.trim();
    if (!code || code.startsWith("%%")) return;
    if (header < 0) {
      if (/^sequenceDiagram$/.test(code)) {
        header = li;
        return;
      }
      if (/^---/.test(code) || /^[\w-]+\s*:/.test(code) || /^[\w-]+$/.test(code)) return; // frontmatter
      throw new UnsupportedEdit("not a sequence diagram");
    }
    // A semicolon ends a statement in Mermaid; in text it is written #59;.
    if (code.replace(/#\w+;/g, "").includes(";")) throw new UnsupportedEdit("semicolons");
    let m;
    if (inBox) {
      if (END.test(line)) {
        stack.pop();
        inBox.endLine = li;
        inBox = null;
        return;
      }
      if (!(m = line.match(DECLARE))) throw new UnsupportedEdit("a box with more than participants in it");
    }
    if ((m = line.match(DECLARE))) {
      const p = participants.get(m[3]);
      if (p?.decl != null) throw new UnsupportedEdit(`${m[3]}, declared twice`);
      const q = mention(m[3]);
      q.kind = m[2];
      q.kindWord = m[2];
      q.label = m[4] ? decodeText(m[4]) : m[3];
      q.decl = li;
      if (inBox) {
        q.box = boxes.length - 1;
        inBox.members.push(q.key);
      }
      return;
    }
    if ((m = line.match(BOX))) {
      if (depth()) throw new UnsupportedEdit("a box inside a block");
      inBox = { key: `box#${boxes.length + 1}`, ...readBox(m[2]), line: li, members: [] };
      boxes.push(inBox);
      stack.push({ type: "box" });
      return;
    }
    if (END.test(line)) {
      const top = stack.pop();
      if (!top) throw new UnsupportedEdit("an end without a block");
      const item = { kind: "close", key: top.key, line: li, depth: depth() };
      items.push(item);
      flow.push(item);
      return;
    }
    if ((m = line.match(OPEN))) {
      blocks += 1;
      const key = `block#${blocks}`;
      const item = { kind: "open", key, word: m[2], label: decodeText(m[3] || ""), line: li, depth: depth() };
      stack.push({ type: "block", key, word: m[2], dividers: 0 });
      items.push(item);
      flow.push(item);
      return;
    }
    if ((m = line.match(DIVIDE))) {
      const top = stack.at(-1);
      if (!top || top.type !== "block" || DIVIDERS[top.word] !== m[2]) throw new UnsupportedEdit(`${m[2]} outside its block`);
      top.dividers += 1;
      const item = { kind: "divider", key: `${top.key}/${top.dividers}`, block: top.key, word: m[2], label: decodeText(m[3] || ""), line: li, depth: depth() - 1 };
      items.push(item);
      flow.push(item);
      return;
    }
    if ((m = line.match(NOTE))) {
      const over = [m[4], m[5]].filter(Boolean);
      over.forEach(mention);
      const side = m[3].toLowerCase().replace(/\s+/g, " ");
      const id = `note:${over.join(",")}`,
        n = (notes.get(id) || 0) + 1;
      notes.set(id, n);
      const raw = m[6].trim();
      const item = { kind: "note", key: `${id}#${n}`, word: m[2], side, over, text: decodeText(raw), line: li, depth: depth() };
      items.push(item);
      flow.push(item);
      return;
    }
    if ((m = line.match(MESSAGE))) {
      const [, , from, arrow, act, to, rest] = m;
      mention(from);
      mention(to);
      const pair = `${from}->${to}`,
        n = (pairs.get(pair) || 0) + 1;
      pairs.set(pair, n);
      const raw = rest.trim();
      const wrap = raw.match(/^(?:no)?wrap:/)?.[0] || "";
      const item = { kind: "message", key: `${pair}#${n}`, from, to, arrow, act, wrap, text: decodeText(raw.slice(wrap.length)), line: li, depth: depth() };
      if (act === "-") {
        if (!(active.get(from) > 0)) throw new UnsupportedEdit(`deactivating ${from}, which isn't active`);
        active.set(from, active.get(from) - 1);
      }
      if (act === "+") active.set(to, (active.get(to) || 0) + 1);
      items.push(item);
      flow.push(item);
      return;
    }
    if ((m = line.match(ACTIVATE))) {
      const who = m[2];
      if (m[1] === "activate") active.set(who, (active.get(who) || 0) + 1);
      else {
        if (!(active.get(who) > 0)) throw new UnsupportedEdit(`deactivating ${who}, which isn't active`);
        active.set(who, active.get(who) - 1);
      }
      flow.push({ kind: m[1], who, line: li });
      return;
    }
    if ((m = line.match(AUTONUMBER))) {
      flow.push({ kind: "autonumber", off: m[1] === "off", start: m[1] && m[1] !== "off" ? Number(m[1]) : null, step: m[2] ? Number(m[2]) : null, line: li });
      return;
    }
    if ((m = line.match(TITLE))) {
      title = decodeText(m[1]);
      return;
    }
    if (ACC.test(line) && !line.includes("{")) return;
    throw new UnsupportedEdit(`line ${li + 1}, which this editor can't read`);
  });
  if (header < 0) throw new UnsupportedEdit("not a sequence diagram");
  if (stack.length) throw new UnsupportedEdit("a block without its end");
  return { type: "sequence", header, participants: [...participants.values()], items, flow, boxes, title, lines };
}

const plainItem = (it) =>
  it.kind === "message"
    ? { kind: "message", from: it.from, to: it.to, text: it.text, arrow: it.arrow }
    : it.kind === "note"
      ? { kind: "note", side: it.side, over: [...it.over], text: it.text }
      : it.kind === "close"
        ? { kind: "close" }
        : { kind: it.kind, word: it.word, label: it.label };

/** The parts of a sequence diagram that the drawing can change, for comparison. */
export function plainSequence(model) {
  return {
    participants: model.participants.map(({ key, label, kind }) => ({ key, label, kind })),
    items: model.items.map(plainItem),
  };
}

export const sameSequence = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/** How a message arrow is drawn: dashed for --, and its arrowheads. */
export function arrowStyle(token) {
  const tail = token.replace(/^<</, "").replace(/^-+/, "");
  return {
    strokeStyle: token.includes("--") ? "dashed" : "solid",
    endArrowhead: tail === ">>" ? "arrow" : tail === "x" ? "bar" : tail === ")" ? "triangle_outline" : null,
    startArrowhead: token.startsWith("<<") ? "arrow" : null,
  };
}

const HEAD = (h) => (!h ? ">" : h === "arrow" || h === "triangle" ? ">>" : h === "bar" || h.startsWith("crowfoot") ? "x" : ")");

/** The Mermaid arrow for a drawn arrow: { arrow, reversed } (only a start arrowhead points back). */
export function arrowOf(el) {
  const dashed = el.strokeStyle && el.strokeStyle !== "solid";
  const start = el.startArrowhead,
    end = el.endArrowhead;
  if (start && end) return { arrow: dashed ? "<<-->>" : "<<->>", reversed: false };
  return { arrow: `${dashed ? "--" : "-"}${HEAD(end || start)}`, reversed: Boolean(start && !end) };
}

const labelOf = (container, byId) => {
  const bound = (container.boundElements || []).find((b) => b.type === "text");
  const text = bound && byId.get(bound.id);
  return text && !text.isDeleted ? (text.originalText ?? text.text ?? "") : "";
};

const ends = (a) => {
  const p = a.points?.length ? a.points : [[0, 0]];
  return [
    { x: a.x + p[0][0], y: a.y + p[0][1] },
    { x: a.x + p.at(-1)[0], y: a.y + p.at(-1)[1] },
  ];
};

const NEAR = 30;

/**
 * Reads a sequence diagram from the drawing: participants ordered by the x of
 * their boxes, and items ordered by y. A message keeps its participants unless
 * an end was moved onto another lifeline. Arrows drawn between two lifelines
 * join as new messages. Returns { participants, items } where items carry
 * ref (their index in model.items, or null when new) and elementId.
 */
export function sequenceFromCanvas(elements, diagramId, model) {
  const live = elements.filter((e) => !e.isDeleted),
    byId = new Map(live.map((e) => [e.id, e]));
  const mine = live.filter((e) => diagramTag(e)?.diagramId === diagramId);
  const role = (e) => diagramTag(e)?.role;
  const heads = mine.filter((e) => role(e) === "node" && (e.type === "rectangle" || e.type === "ellipse"));
  const center = (e) => e.x + (e.width || 0) / 2;
  const participants = heads
    .map((e) => {
      const key = diagramTag(e).key;
      const label = labelOf(e, byId);
      return { key, label: label || key, kind: diagramTag(e).shape === "actor" ? "actor" : "participant", x: center(e), elementId: e.id };
    })
    .sort((a, b) => a.x - b.x);
  const alive = new Set(participants.map((p) => p.key));
  // Where each participant's lifeline is, and where its box is now.
  const lanes = new Map(participants.map((p) => [p.key, [p.x]]));
  for (const e of mine)
    if (role(e) === "decor" && e.type === "line" && diagramTag(e).key.startsWith("life:")) {
      const k = diagramTag(e).key.slice(5);
      if (lanes.has(k)) lanes.get(k).push(e.x + (e.points?.[0]?.[0] || 0));
    }
  const near = (key, x) => (lanes.get(key) || []).some((lx) => Math.abs(lx - x) <= NEAR);
  const closest = (x) => {
    let best = null,
      dist = Infinity;
    for (const [k, xs] of lanes)
      for (const lx of xs)
        if (Math.abs(lx - x) < dist) {
          dist = Math.abs(lx - x);
          best = k;
        }
    return dist <= NEAR ? best : null;
  };
  const resolve = (was, x) => (near(was, x) ? was : closest(x) || was);
  const top = heads.length ? Math.min(...heads.map((e) => e.y)) : 0;
  const bottom = mine.length ? Math.max(...mine.map((e) => e.y + (e.height || 0))) : 0;
  // Keys find messages, notes, dividers and the opening line of each block.
  const index = new Map(model.items.map((it, i) => [it.key, i]).filter(([, i]) => model.items[i].kind !== "close"));
  const items = [];
  for (const e of mine) {
    const t = diagramTag(e),
      i = index.get(t.key),
      it = model.items[i];
    if (t.role === "edge" && e.type === "arrow" && it?.kind === "message") {
      const [s, f] = ends(e);
      const { arrow, reversed } = arrowOf(e);
      let from = resolve(it.from, s.x),
        to = resolve(it.to, f.x);
      if (reversed) [from, to] = [to, from];
      if (!alive.has(from) || !alive.has(to)) continue;
      items.push({ ref: i, kind: "message", from, to, text: labelOf(e, byId), arrow, y: Math.min(s.y, f.y), elementId: e.id });
    } else if (t.role === "note" && it?.kind === "note") {
      if (!it.over.every((k) => alive.has(k))) continue;
      items.push({ ref: i, kind: "note", side: it.side, over: it.over, text: labelOf(e, byId), y: e.y + e.height / 2, elementId: e.id });
    } else if (t.role === "group" && it?.kind === "open") {
      const close = model.items.findIndex((x) => x.kind === "close" && x.key === it.key);
      items.push({ ref: i, kind: "open", word: it.word, label: it.label, y: e.y, elementId: e.id });
      items.push({ ref: close, kind: "close", y: e.y + e.height, elementId: e.id });
    } else if (t.role === "divider" && it?.kind === "divider") {
      items.push({ ref: i, kind: "divider", block: it.block, word: it.word, label: it.label, y: e.y + (e.points?.[0]?.[1] || 0), elementId: e.id });
    }
  }
  // A divider whose block's frame was deleted goes with it.
  const opens = new Set(items.filter((x) => x.kind === "open").map((x) => model.items[x.ref].key));
  const kept = items.filter((x) => x.kind !== "divider" || opens.has(x.block));
  // Arrows drawn between two lifelines are new messages.
  for (const e of live) {
    if (e.type !== "arrow" || diagramTag(e)) continue;
    const bound = [e.startBinding?.elementId, e.endBinding?.elementId].filter(Boolean);
    if (bound.some((id) => !heads.some((h) => h.id === id))) continue;
    const [s, f] = ends(e);
    if (Math.min(s.y, f.y) < top || Math.max(s.y, f.y) > bottom + NEAR) continue;
    let from = closest(s.x),
      to = closest(f.x);
    if (!from || !to) continue;
    const { arrow, reversed } = arrowOf(e);
    if (reversed) [from, to] = [to, from];
    kept.push({ ref: null, kind: "message", from, to, text: labelOf(e, byId), arrow, y: Math.min(s.y, f.y), elementId: e.id });
  }
  kept.sort((a, b) => a.y - b.y || (a.ref ?? Infinity) - (b.ref ?? Infinity));
  return { participants: participants.map(({ key, label, kind, elementId }) => ({ key, label, kind, elementId })), items: kept };
}

/** Whether blocks in `items` still nest: each end closes the last open block, dividers sit inside theirs. */
function checkNesting(items, model) {
  const stack = [];
  for (const it of items) {
    const key = it.ref != null ? model.items[it.ref].key : null;
    if (it.kind === "open") stack.push({ key, last: 0 });
    else if (it.kind === "divider") {
      const top = stack.at(-1),
        n = Number(key.split("/")[1]);
      if (!top || top.key !== model.items[it.ref].block || n < top.last) return false;
      top.last = n;
    } else if (it.kind === "close") {
      if (stack.pop()?.key !== key) return false;
    }
  }
  return !stack.length;
}

/**
 * Leaves out blocks the drawing emptied (their last message dragged out, or
 * their participants deleted): Mermaid can't draw a block with nothing in it.
 * Blocks that were already empty in the code stay.
 */
function dropEmptied(items, model) {
  const keyOf = (it) => (it.kind === "divider" ? it.block : model.items[it.ref].key);
  const wasEmpty = new Set();
  model.items.forEach((it, i) => {
    let j = i + 1;
    while (model.items[j]?.kind === "divider" && model.items[j].block === it.key) j++;
    if (it.kind === "open" && model.items[j]?.kind === "close") wasEmpty.add(it.key);
  });
  let list = items;
  for (;;) {
    const gone = new Set();
    list.forEach((it, i) => {
      if (it.kind !== "open" || wasEmpty.has(keyOf(it))) return;
      let j = i + 1;
      while (list[j]?.kind === "divider" && list[j].block === keyOf(it)) j++;
      if (list[j]?.kind === "close" && keyOf(list[j]) === keyOf(it)) gone.add(keyOf(it));
    });
    if (!gone.size) return list;
    list = list.filter((it) => !((it.kind === "open" || it.kind === "close" || it.kind === "divider") && gone.has(keyOf(it))));
  }
}

const indentOf = (line) => line.match(/^\s*/)[0];

function declSource(kind, key, label) {
  return `${kind} ${key}${label && label !== key ? ` as ${encodeText(label)}` : ""}`;
}

function messageSource({ from, to, arrow, text }, act = "", wrap = "") {
  return `${from}${arrow}${act}${to}:${text || wrap ? ` ${wrap}${encodeText(text)}` : ""}`;
}

function rewriteItem(line, it, w) {
  if (it.kind === "message") {
    if (w.from === it.from && w.to === it.to && w.arrow === it.arrow) {
      if (w.text === it.text) return null;
      const colon = line.length - line.match(MESSAGE)[6].length;
      return `${line.slice(0, colon)}${w.text || it.wrap ? ` ${it.wrap}${encodeText(w.text)}` : ""}`;
    }
    return indentOf(line) + messageSource(w, it.act, it.wrap);
  }
  if (it.kind === "note" && w.text !== it.text) {
    const m = line.match(NOTE);
    return `${line.slice(0, line.length - m[6].length)} ${encodeText(w.text)}`;
  }
  return null;
}

const DROP = "\u0000";

/** Removes deactivations that no longer have an activation to end, after messages moved. */
function fixActivations(text) {
  const model = parseSequenceLoose(text);
  const lines = [...model.lines],
    count = new Map();
  let changed = false;
  for (const f of model.flow) {
    if (f.kind === "message") {
      if (f.act === "-") {
        if (count.get(f.from) > 0) count.set(f.from, count.get(f.from) - 1);
        else {
          lines[f.line] = lines[f.line].replace(MESSAGE, (_, ind, from, arrow, __, to, rest) => `${ind}${from}${arrow}${to}:${rest}`);
          changed = true;
        }
      }
      if (f.act === "+") count.set(f.to, (count.get(f.to) || 0) + 1);
    } else if (f.kind === "activate") count.set(f.who, (count.get(f.who) || 0) + 1);
    else if (f.kind === "deactivate") {
      if (count.get(f.who) > 0) count.set(f.who, count.get(f.who) - 1);
      else {
        lines[f.line] = DROP;
        changed = true;
      }
    }
  }
  return changed ? lines.filter((l) => l !== DROP).join("\n") : text;
}

// Activations are checked by fixActivations, so reading must not fail on them first.
function parseSequenceLoose(text) {
  const lines = text.split("\n");
  const flow = [];
  lines.forEach((line, li) => {
    let m;
    if ((m = line.match(MESSAGE))) flow.push({ kind: "message", from: m[2], to: m[5], act: m[4], line: li });
    else if ((m = line.match(ACTIVATE))) flow.push({ kind: m[1], who: m[2], line: li });
  });
  return { lines, flow };
}

/** Declares every participant, in `want` order, where the declarations start. */
function pinParticipants(text, want) {
  const model = parseSequence(text);
  if (model.boxes.length) throw new UnsupportedEdit("box groups, which fix where participants go");
  const lines = [...model.lines],
    byKey = new Map(model.participants.map((p) => [p.key, p]));
  const firstItem = model.items[0]?.line ?? lines.length;
  const decls = model.participants.filter((p) => p.decl != null).map((p) => p.decl);
  let at = decls.length && Math.min(...decls) < firstItem ? Math.min(...decls) : firstItem;
  if (at === lines.length) {
    while (at > model.header + 1 && !lines[at - 1].trim()) at--;
  }
  const indent =
    (decls.length ? indentOf(lines[Math.min(...decls)]) : null) ??
    (model.items[0] ? indentOf(lines[model.items[0].line]) : `${indentOf(lines[model.header])}    `);
  for (const d of decls) lines[d] = DROP;
  const written = want.participants.map((w) => {
    const p = byKey.get(w.key);
    if (p?.decl != null && p.label === w.label && p.kind === w.kind) return indent + model.lines[p.decl].trim();
    return indent + declSource(w.kind, w.key, w.label);
  });
  lines.splice(at, 0, ...written);
  return lines.filter((l) => l !== DROP).join("\n");
}

/**
 * Applies `want` (participants and items in order, as from
 * sequenceFromCanvas) to `source` by moving and rewriting lines. Throws
 * UnsupportedEdit when the change can't be written safely.
 */
export function patchSequence(source, want) {
  const model = parseSequence(source);
  if (!checkNesting(want.items, model)) throw new UnsupportedEdit("blocks that overlap");
  const lines = [...model.lines];
  const alive = new Set(want.participants.map((p) => p.key)),
    wantP = new Map(want.participants.map((p) => [p.key, p]));
  for (const p of model.participants) {
    if (p.decl == null) continue;
    if (!alive.has(p.key)) lines[p.decl] = DROP;
    else if (wantP.get(p.key).label !== p.label)
      lines[p.decl] = indentOf(lines[p.decl]) + declSource(p.kindWord || p.kind, p.key, wantP.get(p.key).label);
  }
  for (const f of model.flow) if ((f.kind === "activate" || f.kind === "deactivate") && !alive.has(f.who)) lines[f.line] = DROP;
  const used = new Set(want.items.filter((w) => w.ref != null).map((w) => w.ref));
  for (const w of want.items) {
    if (w.ref == null) continue;
    const it = model.items[w.ref];
    const next = rewriteItem(lines[it.line], it, w);
    if (next !== null) lines[it.line] = next;
  }
  // Each item owns its line and the lines after it, up to the next item.
  let suffix = lines.length;
  while (suffix > 0 && !String(lines[suffix - 1]).trim()) suffix--;
  const firstLine = model.items.length ? model.items[0].line : suffix;
  const units = model.items.map((it, i) => ({
    line: it.line,
    rest: range(it.line + 1, i + 1 < model.items.length ? model.items[i + 1].line : Math.max(suffix, it.line + 1)),
    extra: [],
  }));
  const prefixExtra = [];
  model.items.forEach((it, i) => {
    if (used.has(i)) return;
    // Lines after a removed item stay with the kept item before it.
    let j = i - 1;
    while (j >= 0 && !used.has(j)) j--;
    (j >= 0 ? units[j].extra : prefixExtra).push(...units[i].extra, ...units[i].rest);
    units[i].extra = [];
  });
  const base = model.items.find((it) => it.depth === 0) ? indentOf(lines[model.items.find((it) => it.depth === 0).line]) : `${indentOf(lines[model.header])}    `;
  const nested = model.items.find((it) => it.depth === 1);
  const step = nested ? indentOf(lines[nested.line]).slice(base.length) || "    " : "    ";
  const reindent = (line, shift) => {
    if (!shift || !line.trim()) return line;
    if (shift > 0) return step.repeat(shift) + line;
    let cut = step.length * -shift;
    let i = 0;
    while (i < line.length && cut > 0 && /\s/.test(line[i])) {
      i++;
      cut--;
    }
    return line.slice(i);
  };
  const body = [];
  let depth = 0;
  for (const w of want.items) {
    if (w.kind === "close") depth--;
    const d = w.kind === "divider" ? depth - 1 : depth;
    if (w.kind === "open") depth++;
    if (w.ref == null) {
      body.push(base + step.repeat(Math.max(0, d)) + messageSource(w));
      continue;
    }
    const it = model.items[w.ref],
      u = units[w.ref],
      shift = d - it.depth;
    for (const li of [u.line, ...u.rest, ...u.extra]) if (lines[li] !== DROP) body.push(reindent(lines[li], shift));
  }
  const out = [
    ...lines.slice(0, firstLine).filter((l) => l !== DROP),
    ...prefixExtra.map((li) => lines[li]).filter((l) => l !== DROP),
    ...body,
    ...lines.slice(suffix).filter((l) => l !== DROP),
  ];
  let text = fixActivations(out.join("\n"));
  const order = (m) => JSON.stringify(m.participants.map(({ key, label, kind }) => [key, label, kind]));
  const wanted = JSON.stringify(want.participants.map(({ key, label, kind }) => [key, label, kind]));
  if (order(parseSequence(text)) !== wanted) text = pinParticipants(text, want);
  const check = plainSequence(parseSequence(text));
  const target = { participants: want.participants.map(({ key, label, kind }) => ({ key, label, kind })), items: want.items.map(plainItem) };
  if (!sameSequence(check, target)) throw new UnsupportedEdit("a change this editor can't write safely");
  return text;
}

function range(a, b) {
  const out = [];
  for (let i = a; i < b; i++) out.push(i);
  return out;
}

/**
 * The code the drawing of sequence diagram `diagramId` now shows. Returns
 * null when nothing changed, { source, assign } for new code (with the keys
 * its messages, notes and blocks now have), or throws UnsupportedEdit.
 */
export function sequenceToCode(elements, diagramId, source) {
  const model = parseSequence(source);
  const want = sequenceFromCanvas(elements, diagramId, model);
  // Two ends that swapped places read the same as before, so nesting is checked first.
  if (!checkNesting(want.items, model)) throw new UnsupportedEdit("blocks that overlap");
  want.items = dropEmptied(want.items, model);
  const target = { participants: want.participants.map(({ key, label, kind }) => ({ key, label, kind })), items: want.items.map(plainItem) };
  if (sameSequence(plainSequence(model), target)) return null;
  const next = patchSequence(source, want);
  const after = parseSequence(next);
  const assign = new Map();
  const byId = new Map(elements.map((e) => [e.id, e]));
  const role = { message: "edge", note: "note", open: "group", divider: "divider" };
  want.items.forEach((w, i) => {
    if (w.kind === "close") return;
    const key = after.items[i].key,
      e = byId.get(w.elementId);
    if (!e || diagramTag(e)?.key === key) return;
    assign.set(e.id, { key, role: role[w.kind] });
    const bound = (e.boundElements || []).find((b) => b.type === "text");
    if (bound) assign.set(bound.id, { key, role: "label" });
  });
  return { source: next, assign };
}
