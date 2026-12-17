// Mermaid state diagrams as boxes and arrows, both ways. A state is a
// rounded box showing its description (or its ID); [*] is a filled dot where
// the diagram starts and a ringed dot where it ends; a choice is a small
// diamond and a fork or join a black bar. A transition is an arrow with its
// label as text. Composite states, concurrency and notes are left to Mermaid.
import { UnsupportedEdit } from "./flowchart.js";
import { keyFor } from "./canvas.js";
import { BLANK, bodyOf, tailOf, edgeKeys, graphToCode, layoutGraph } from "./graph.js";

const HEADER = /^\s*stateDiagram(-v2)?\s*$/;
const NAME = "[\\p{L}\\p{N}_]+";
const END = "[*]";
export const START_KEY = "[*]",
  END_KEY = "[*]end";
const TRANSITION = new RegExp(`^(${NAME}|\\[\\*\\])\\s*-->\\s*(${NAME}|\\[\\*\\])\\s*(?::(.*))?$`, "u");
const STATE_AS = new RegExp(`^state\\s+"([^"]*)"\\s+as\\s+(${NAME})\\s*$`, "u");
const STATE = new RegExp(`^state\\s+(${NAME})\\s*(?:<<\\s*(choice|fork|join)\\s*>>)?\\s*$`, "u");
const DESCRIPTION = new RegExp(`^(${NAME})\\s*:(.*)$`, "u");
const DECORATION = /^(classDef|class|style|accTitle|accDescr|click)\b/;
const TARGETED = new RegExp(`^(?:style|click)\\s+(${NAME})\\b`, "u");
const RESERVED = new Set(["state", "note", "end", "direction", "class", "classDef", "style", "click", "as"]);

/**
 * Reads a state diagram. Returns { type, nodes, edges, lines, direction,
 * insertAt, indent } where nodes are states ({ key, shape, descriptions,
 * defs, refs, … }; [*] is START_KEY or END_KEY) and edges transitions
 * ({ key, from, to, label, line }). Throws UnsupportedEdit for composite
 * states, notes and other syntax it doesn't know.
 */
export function parseState(source) {
  const { lines, first } = bodyOf(source, HEADER);
  const nodes = new Map(),
    edges = [];
  let direction = null;
  const node = (key, shape = "state") => {
    if (!nodes.has(key)) nodes.set(key, { key, shape, descriptions: [], defs: [], refs: [], descLines: [] });
    return nodes.get(key);
  };
  for (let i = first; i < lines.length; i++) {
    const raw = lines[i],
      line = raw.trim();
    if (BLANK.test(raw)) continue;
    let m;
    if ((m = /^direction\s+(TB|TD|BT|LR|RL)$/.exec(line))) {
      direction = m[1] === "TD" ? "TB" : m[1];
      continue;
    }
    if (/^accDescr\s*\{/.test(line)) {
      while (i < lines.length && !lines[i].includes("}")) i++;
      continue;
    }
    if (DECORATION.test(line)) {
      if ((m = TARGETED.exec(line))) node(m[1]).refs.push(i);
      continue;
    }
    if (/^note\b/.test(line)) throw new UnsupportedEdit("notes");
    if (/\{\s*$/.test(line) || line === "}" || line === "--") throw new UnsupportedEdit("composite states");
    if ((m = TRANSITION.exec(line))) {
      const from = m[1] === END ? START_KEY : m[1],
        to = m[2] === END ? END_KEY : m[2];
      node(from, from === START_KEY ? "start" : "state");
      node(to, to === END_KEY ? "end" : "state");
      edges.push({ from, to, label: (m[3] ?? "").trim(), line: i });
      continue;
    }
    if ((m = STATE_AS.exec(line))) {
      const n = node(m[2]);
      n.descriptions.push(m[1]);
      n.asLine = i;
      n.defs.push(i);
      continue;
    }
    if ((m = STATE.exec(line))) {
      const n = node(m[1]);
      if (m[2]) n.shape = m[2];
      n.defs.push(i);
      n.declLine ??= i;
      continue;
    }
    if ((m = DESCRIPTION.exec(line))) {
      const n = node(m[1]);
      n.descriptions.push(m[2].trim());
      n.descLines.push(i);
      n.defs.push(i);
      continue;
    }
    if ((m = new RegExp(`^(${NAME})$`, "u").exec(line))) {
      node(m[1]).defs.push(i);
      continue;
    }
    throw new UnsupportedEdit(`a line this editor can't read (${line.slice(0, 40)})`);
  }
  for (const n of nodes.values()) n.label = n.shape === "state" ? n.descriptions.join("\n") || n.key : "";
  const { insertAt, indent } = tailOf(lines, first);
  return { type: "state", nodes: [...nodes.values()], edges: edgeKeys(edges), lines, direction, insertAt, indent };
}

const LOOKS = {
  state: { type: "rectangle", roundness: { type: 3 }, strokeColor: "#1e1e1e", backgroundColor: "#ebfbee", fillStyle: "solid", strokeWidth: 2, roughness: 1 },
  choice: { type: "diamond", roundness: { type: 2 }, strokeColor: "#1e1e1e", backgroundColor: "#ebfbee", fillStyle: "solid", strokeWidth: 2, roughness: 1 },
  fork: { type: "rectangle", roundness: null, strokeColor: "#1e1e1e", backgroundColor: "#1e1e1e", fillStyle: "solid", strokeWidth: 1, roughness: 0 },
  start: { type: "ellipse", roundness: null, strokeColor: "#1e1e1e", backgroundColor: "#1e1e1e", fillStyle: "solid", strokeWidth: 1, roughness: 0 },
  end: { type: "ellipse", roundness: null, strokeColor: "#1e1e1e", backgroundColor: "#1e1e1e", fillStyle: "solid", strokeWidth: 4, strokeStyle: "solid", roughness: 0 },
};
const SIZES = { choice: [44, 44], fork: [120, 10], join: [120, 10], start: [26, 26], end: [30, 30] };

/** The state shape an element stands for, keeping start, end, fork and join as tagged. */
function shapeOf(c, old) {
  if (old && old.shape !== "state" && old.shape !== "choice") return old.shape;
  return c.element.type === "diamond" ? "choice" : "state";
}

const idFor = (label, taken) => {
  let key = keyFor(label.replace(/\n/g, " ") || "State", taken);
  if (RESERVED.has(key)) {
    taken.delete(key);
    key = keyFor(`${key}_`, taken);
  }
  return key;
};

export const STATE_KIND = {
  type: "state",
  parse: parseState,
  skipNode: (n) => n.shape === "start" || n.shape === "end",
  sigNode: (n) => JSON.stringify([n.shape, n.label]),
  sigEdge: (e) => JSON.stringify([e.label]),
  fromCanvas(c, old, taken) {
    const shape = shapeOf(c, old);
    const text = c.text.trim();
    if (old) return { key: old.key, shape, label: shape === "state" ? text || old.key : "" };
    if (shape === "start" || shape === "end") throw new UnsupportedEdit("a new start or end");
    const key = idFor(text, taken);
    return { key, shape, label: shape === "state" ? text || key : "" };
  },
  edgeFromCanvas(c) {
    const label = c.text.trim();
    if (/\n/.test(label)) throw new UnsupportedEdit("line breaks in a transition label");
    return { label };
  },
  nodeEdit(old, n, model) {
    const replace = new Map(),
      append = [];
    const pad = (i) => model.lines[i].match(/^\s*/)[0];
    if (old.shape !== n.shape) {
      // A state turned into a choice, or back.
      const decl = n.shape === "choice" ? `state ${n.key} <<choice>>` : `state ${n.key}`;
      if (old.declLine !== undefined) replace.set(old.declLine, [pad(old.declLine) + decl]);
      else if (n.shape === "choice") append.push(decl);
    }
    if (n.shape === "state" && old.label !== n.label) {
      const want = n.label === n.key ? [] : n.label.split("\n").map((l) => l.trim()).filter(Boolean);
      for (const i of old.descLines) replace.set(i, []);
      if (old.asLine !== undefined) {
        if (want.length > 1) throw new UnsupportedEdit("line breaks in a state written with `state \"…\" as`");
        replace.set(old.asLine, want.length ? [`${pad(old.asLine)}state "${want[0].replace(/"/g, "'")}" as ${n.key}`] : [`${pad(old.asLine)}state ${n.key}`]);
      } else if (old.descLines.length) {
        const at = old.descLines[0];
        replace.set(at, want.map((d) => `${pad(at)}${n.key} : ${d}`));
      } else append.push(...want.map((d) => `${n.key} : ${d}`));
    }
    return { replace, append };
  },
  nodeLines(n) {
    if (n.shape === "choice") return [`state ${n.key} <<choice>>`];
    const want = n.label === n.key ? [] : n.label.split("\n").map((l) => l.trim()).filter(Boolean);
    return want.length ? want.map((d) => `${n.key} : ${d}`) : [n.key];
  },
  declare: (n) => (n.shape === "choice" ? [`state ${n.key} <<choice>>`] : n.shape === "fork" || n.shape === "join" ? [`state ${n.key} <<${n.shape}>>`] : [n.key]),
  edgeLine: (e) =>
    `${e.from === START_KEY ? END : e.from} --> ${e.to === END_KEY ? END : e.to}${e.label ? ` : ${e.label}` : ""}`,
  box(n, { measure, fontSize }) {
    const look = LOOKS[n.shape === "join" ? "fork" : n.shape] || LOOKS.state;
    if (SIZES[n.shape]) {
      const [w, h] = SIZES[n.shape];
      return { w, h, shape: n.shape, element: look, label: null };
    }
    const t = measure(n.label, fontSize);
    return { w: Math.max(120, t.width + 40), h: Math.max(56, t.height + 24), shape: "state", element: look, label: { text: n.label, fontSize } };
  },
  arrow: (e) => ({ endArrowhead: "arrow", label: e.label }),
  spacing: { rankGap: 80, nodeGap: 60 },
  empty: (m) => !m.nodes.length,
};

export const layoutState = (model, options) => layoutGraph(STATE_KIND, model, options);
export const stateToCode = (elements, diagramId, source) => graphToCode(STATE_KIND, elements, diagramId, source);
